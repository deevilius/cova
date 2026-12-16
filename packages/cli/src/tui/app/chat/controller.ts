import { type AcpConnection, spawnCopilotAcp } from '../../../acp/connection.js';
import { AuditLog, recordAiChanges } from '../../../acp/audit.js';
import { isAutoApproved, loadAutoApproveRules, type AutoApproveRules } from '../../../acp/autoApprove.js';
import { GuardedEvents } from '../../../acp/guardrails.js';
import {
  AcpUnavailable,
  type AgentSession,
  type ElicitationRequest,
  type ElicitationResult,
  openAgentSession,
  type PermissionRequest,
  type SessionEvents,
  type ToolCall,
} from '../../../acp/session.js';
import { type ChatRequest, shellCommand } from '../../../ui/agentChat.js';
import * as chat from './model.js';
import type { ChatState } from './model.js';

/** Starts the audit log of a chat (see {@link AuditLog}). */
export function startAudit(request: ChatRequest, mode: string): AuditLog {
  return AuditLog.start(request.workspaceRoot, { agent: request.agent, mode, cova: request.version });
}

/** The terminal bell – a waiting question is noticed even when the window is in the background. */
const BELL = '\u0007';

/** Starts Copilot CLI in ACP mode; replaced in tests. */
export type Connect = (request: ChatRequest) => { connection: AcpConnection; stop(): void };

const connectCopilot: Connect = (request) => {
  const copilot = spawnCopilotAcp(request.copilot, { agent: request.agent, cwd: request.workspaceRoot });
  return { connection: copilot.connection, stop: () => copilot.child.kill() };
};

/**
 * One chat with a COVA agent inside the cova app: talks to Copilot CLI over ACP and keeps what the screen shows
 * – the conversation, the running step and the question the agent waits for – in a small store.
 */
export class ChatController implements SessionEvents {
  private state: ChatState;
  private readonly listeners = new Set<() => void>();
  private pending: ((answer: unknown) => void) | undefined;
  private session: AgentSession | undefined;
  private stopCopilot: (() => void) | undefined;
  private interrupts = 0;
  private ending = false;
  private readonly autoApprove: AutoApproveRules;

  constructor(
    readonly request: ChatRequest,
    private readonly options: { connect?: Connect; bell?: () => void; audit?: AuditLog | false } = {},
  ) {
    this.state = chat.initialChat(request.firstPrompt);
    this.autoApprove = loadAutoApproveRules(request.workspaceRoot);
  }

  get = (): ChatState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private set(update: (state: ChatState) => ChatState): void {
    const next = update(this.state);
    if (next !== this.state) {
      this.state = next;
      this.listeners.forEach((listener) => listener());
    }
  }

  private ring(): void {
    (this.options.bell ?? (() => process.stdout.isTTY && process.stdout.write(BELL)))();
  }

  /** Waits for the screen to answer the question in the state. */
  private wait<T>(): Promise<T> {
    this.ring();
    return new Promise((resolve) => {
      this.pending = (answer) => resolve(answer as T);
    });
  }

  /** The screen's answer to the open question (a permission option, form content or the next message). */
  answer(value: unknown): void {
    const pending = this.pending;
    this.pending = undefined;
    this.set(chat.answered);
    pending?.(value);
  }

  // ---- SessionEvents -----------------------------------------------------------------------------------------

  text(chunk: string): void {
    this.set((state) => chat.addText(state, chunk));
  }

  toolCall(call: ToolCall): void {
    this.set((state) => chat.startStep(state, call));
  }

  toolCallUpdate(call: ToolCall): void {
    this.set((state) => chat.updateStep(state, call, this.request.workspaceRoot));
  }

  async permission(request: PermissionRequest): Promise<string | undefined> {
    const call = { ...this.state.calls[request.toolCall.toolCallId], ...request.toolCall };
    const command = shellCommand(call);
    const allow = request.options.find((option) => option.kind === 'allow_once');
    if (command && allow && isAutoApproved(command, this.autoApprove)) {
      return allow.optionId;
    }
    this.set((state) => chat.askPermission(state, request, this.request.workspaceRoot));
    return this.wait<string | undefined>();
  }

  async elicit(request: ElicitationRequest): Promise<ElicitationResult> {
    this.set((state) => chat.askForm(state, request));
    const content = await this.wait<Record<string, unknown> | undefined>();
    return content ? { action: 'accept', content } : { action: 'cancel' };
  }

  warn(message: string): void {
    this.set((state) => chat.addNote(state, message, 'warn'));
  }

  // ---- the session -------------------------------------------------------------------------------------------

  /**
   * Runs the chat until the tester is done: the first prompt, then a reply after every turn of the agent. Other
   * errors end the chat with the error in it; only `AcpUnavailable` (Copilot has no ACP mode) is thrown.
   */
  async run(): Promise<ChatState> {
    const copilot = (this.options.connect ?? connectCopilot)(this.request);
    this.stopCopilot = copilot.stop;
    const audit =
      this.options.audit === false ? undefined : (this.options.audit ?? startAudit(this.request, 'chat'));
    // the guard rails sit in front of this screen: hard refusals first, then auto-approve, then the tester
    const events = new GuardedEvents(this, {
      root: this.request.workspaceRoot,
      autoApprove: this.autoApprove,
      audit,
    });
    try {
      this.session = await openAgentSession(copilot.connection, {
        agent: this.request.agent,
        cwd: this.request.workspaceRoot,
        version: this.request.version,
        events,
      });
      audit?.write('session-open', { sessionId: this.session.sessionId });
      this.set((state) => chat.started(state, this.session!.sessionId));
      let message: string | undefined = this.request.firstPrompt;
      while (message && !this.ending) {
        this.interrupts = 0;
        audit?.write('prompt', { text: message });
        const stopReason = await this.session.prompt(message);
        events.flushText();
        audit?.write('turn-end', { stopReason });
        if (this.ending) {
          break;
        }
        this.set((state) => chat.endTurn(state, stopReason));
        const reply = (await this.wait<string | undefined>())?.trim();
        message = reply && reply !== '/done' ? reply : undefined;
        if (message) {
          const text = message;
          this.set((state) => chat.sendReply(state, text));
        }
      }
      this.set((state) => chat.endChat(state, this.request.workspaceRoot));
    } catch (error) {
      if (error instanceof AcpUnavailable && !this.session) {
        throw error; // nothing happened yet: the caller hands over to Copilot CLI instead
      }
      const message = this.ending ? undefined : error instanceof Error ? error.message : String(error);
      this.set((state) => chat.endChat(state, this.request.workspaceRoot, message));
      audit?.write('error', { message });
    } finally {
      events.flushText();
      audit?.write('session-end', { changedFiles: this.state.changedFiles });
      recordAiChanges(this.request.workspaceRoot, this.request.agent, this.state.changedFiles);
      copilot.connection.close();
      copilot.stop();
    }
    return this.state;
  }

  /**
   * Ctrl+C: a question is answered with "no" (deny, cancel, done); else the first one stops the agent's step, the
   * second ends the chat (while Copilot is still starting, the first one does).
   */
  interrupt(): void {
    const ask = this.state.ask;
    if (ask && this.pending) {
      this.answer(ask.kind === 'permission' ? ask.deny : undefined);
      if (ask.kind !== 'reply') {
        this.session?.cancel();
      }
      return;
    }
    this.interrupts += 1;
    if (this.interrupts === 1 && this.session) {
      this.session?.cancel();
      this.set((state) => ({ ...state, activity: 'Stopping …' }));
    } else {
      this.end();
    }
  }

  /** Ends the chat at once (the app closes, or a second Ctrl+C). */
  end(): void {
    this.ending = true;
    this.answer(undefined);
    this.stopCopilot?.();
  }
}
