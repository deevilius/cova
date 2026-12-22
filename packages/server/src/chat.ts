import fs from 'node:fs';
import path from 'node:path';

import { describeDefinition, describeRules } from '@comdirect-qa/cova-core/rules';
import { AuditLog, recordAiChanges } from '@comdirect-qa/cova-engine/ai/audit.js';
import { type AutoApproveRules, loadAutoApproveRules } from '@comdirect-qa/cova-engine/ai/autoApprove.js';
import { GuardedEvents } from '@comdirect-qa/cova-engine/ai/guardrails.js';
import type {
  AgentSession,
  ElicitationRequest,
  ElicitationResult,
  PermissionRequest,
  SessionEvents,
  StopReason,
  ToolCall,
} from '@comdirect-qa/cova-engine/ai/session.js';
import {
  type AgentName,
  agentPrompt,
  agents,
  nextSteps,
  type NextStep,
} from '@comdirect-qa/cova-engine/commands/agent.js';
import { nextTestCaseId, scanLibrary } from '@comdirect-qa/cova-engine/commands/library.js';
import {
  changedFiles,
  denyOption,
  editedFiles,
  type FormField,
  formFields,
  permissionChoices,
  shellCommand,
} from '@comdirect-qa/cova-engine/ai/toolCalls.js';
import { loadRules } from '@comdirect-qa/cova-engine/rules.js';
import type { ProjectInfo } from '@comdirect-qa/cova-engine/workspace.js';
import { HttpError } from './http.js';

// ---------------------------------------------------------------------------------------------------------------
// What the browser sees

/** A step the agent takes, as the chat shows it. */
export interface ChatTool {
  id: string;
  title: string;
  kind?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  command?: string;
  files: string[];
  /** The changes of an edit, cut to a readable size – shown before the tester allows it. */
  diffs: Array<{ path: string; oldText?: string; newText: string }>;
}

export type ChatItem =
  | { id: number; kind: 'user'; text: string }
  | { id: number; kind: 'agent'; text: string }
  | { id: number; kind: 'warning'; text: string }
  | { id: number; kind: 'tool'; tool: ChatTool }
  | {
      id: number;
      kind: 'permission';
      tool: ChatTool;
      choices: Array<{ value: string; label: string }>;
      /** The label of the answer, once given (`Allow once`, `Deny`, …). */
      answer?: string;
    }
  | {
      id: number;
      kind: 'question';
      message: string;
      fields: FormField[];
      answer?: 'accepted' | 'declined';
    };

export interface ChatState {
  id: number;
  agent: AgentName;
  /** e.g. `Write tests` */
  title: string;
  project?: string;
  /** The Jira ticket the chat was started from. */
  ticket?: string;
  status: 'starting' | 'working' | 'waiting' | 'idle' | 'ended' | 'failed';
  items: ChatItem[];
  /** Set when the session ended: the files the agent changed and what to do next. */
  changedFiles?: string[];
  next?: NextStep[];
  /** For "Continue in Copilot: copilot --resume=<id>". */
  sessionId?: string;
  error?: string;
  /** The audit log of the session, from the repository root. */
  audit?: string;
}

// ---------------------------------------------------------------------------------------------------------------
// The agent behind the chat

/** An open session with an agent and how to end it – {@link copilotBackend}, or a fake in tests. */
export interface ChatConnection {
  session: AgentSession;
  close(): void;
}

/** Opens a session with a COVA custom agent; every event goes to `events` (the guard rails sit in front of them). */
export type ChatBackend = (options: {
  agent: string;
  cwd: string;
  version: string;
  events: SessionEvents;
}) => Promise<ChatConnection>;

/** GitHub Copilot SDK (decision 0005). The guard rails and the audit log sit in `events`. */
export const copilotBackend: ChatBackend = async (options) => {
  const { openAgentConnection } = await import('@comdirect-qa/cova-engine/ai/backend.js');
  try {
    return await openAgentConnection(options);
  } catch (error) {
    throw new HttpError(503, (error as Error).message);
  }
};

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers

const MAX_DIFF = 6000;

function cut(text: string): string {
  return text.length > MAX_DIFF
    ? `${text.slice(0, MAX_DIFF)}\n… (${text.length - MAX_DIFF} more characters)`
    : text;
}

/** A tool call as the chat shows it: title, command or files, and the diffs of an edit. */
export function chatTool(call: ToolCall, root: string): ChatTool {
  const command = shellCommand(call);
  return {
    id: call.toolCallId,
    title: (call.title ?? call.kind ?? 'Working').replace(/\s+/g, ' ').trim(),
    ...(call.kind ? { kind: call.kind } : {}),
    status: call.status ?? 'pending',
    ...(command !== undefined ? { command } : {}),
    files: editedFiles(call, root),
    diffs: (call.content ?? [])
      .filter((item) => item.type === 'diff' && item.path && typeof item.newText === 'string')
      .map((item) => ({
        path: editedFiles({ toolCallId: '', content: [{ type: 'diff', path: item.path }] }, root)[0]!,
        ...(item.oldText ? { oldText: cut(item.oldText) } : {}),
        newText: cut(item.newText!),
      })),
  };
}

/**
 * The prompt that asks the planner for draft cases of the test library (decision 0004), from a Jira ticket, a
 * Confluence page or a description: with the next free id and the capabilities of the project, so the agent
 * neither guesses ids nor invents capabilities. With `gherkin`, every case also gets a `## Gherkin` section.
 */
export function libraryCasesPrompt(
  project: ProjectInfo,
  source: string,
  { gherkin = false, ticket }: { gherkin?: boolean; ticket?: string } = {},
): string {
  const library = scanLibrary(project.root, project.name);
  const rules = loadRules(project.root);
  const firstId = nextTestCaseId(
    library.prefix,
    library.cases.map((testCase) => testCase.id),
  );
  const capabilities = library.capabilities.map(({ domain, name }) => `${domain}/${name}`);
  return [
    `Write draft test cases for the test library of project ${project.name} from: ${source}`,
    '',
    `Follow docs/guide/test-library.md exactly. One file per case: projects/${project.name}/qa/library/<domain>/<capability>/<id>.md,`,
    `with "status: draft". Start at id ${firstId} and count up; never reuse a number.`,
    capabilities.length > 0
      ? `Capabilities of the project (<domain>/<capability>): ${capabilities.join(', ')}. Use one of them; if none fits, propose a new one and ask me first.`
      : 'The project has no capabilities.yml yet: propose the capabilities and ask me before you create it.',
    'Reusable regression cases by business capability – not a copy of the ticket. Business language, numbered steps,',
    'expected results. Read the source first: a Confluence page with "npx cova confluence page <url|id>"; for a Jira',
    'ticket you cannot read, ask me to paste its description and acceptance criteria.',
    ...(ticket
      ? [
          `Every case names the ticket in its front matter: "jira: [${ticket}]" – keep other tickets a case already names.`,
        ]
      : []),
    ...(gherkin
      ? [
          'Also write a "## Gherkin" section in every case: one fenced ```gherkin block that follows the steps and',
          'expected results – Given/When/Then in business language, no selectors or technical details.',
        ]
      : []),
    '',
    'Rules of the project for a test case (cova.rules.ts) – where they differ from the guide, they win:',
    ...[
      ...describeDefinition(rules.testCase),
      ...describeRules(rules, gherkin ? ['case', 'gherkin'] : ['case']),
    ].map((rule) => `- ${rule}`),
    '',
    `When done, run "npx cova qa check -p ${project.name}" and list the cases you wrote.`,
  ].join('\n');
}

// ---------------------------------------------------------------------------------------------------------------
// The chat

/** What starts a chat in the browser. */
export interface ChatStart {
  agent: AgentName;
  project?: ProjectInfo;
  input?: string;
  /** Draft test cases for the library (the planner, with {@link libraryCasesPrompt}). */
  libraryCases?: boolean;
  /** With {@link libraryCases}: also a `## Gherkin` scenario per case. */
  gherkin?: boolean;
  /** The Jira ticket the chat is about, to go back to; with {@link libraryCases} every case names it in `jira`. */
  ticket?: string;
}

type Pending =
  | {
      kind: 'permission';
      resolve: (optionId: string | undefined) => void;
      deny?: string;
      labels: Map<string, string>;
    }
  | { kind: 'question'; resolve: (result: ElicitationResult) => void };

/**
 * One chat with a COVA agent at a time, shown in the browser: the agent's text and steps arrive as `chat` events,
 * its permission requests and questions wait for an answer from the page. The guard rails of `cova ai`
 * ({@link GuardedEvents}) sit in front of the page: hard refusals and auto-approvals never reach it, everything is
 * written to the audit log, "always" is never offered. Maintenance sessions stay in the terminal.
 */
export class ChatManager {
  private state: ChatState | undefined;
  private project: ProjectInfo | undefined;
  private connection: ChatConnection | undefined;
  private events: GuardedEvents | undefined;
  private audit: AuditLog | undefined;
  private readonly calls = new Map<string, ToolCall>();
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  private nextItem = 1;
  private timer: NodeJS.Timeout | undefined;

  constructor(
    private readonly root: string,
    private readonly version: string,
    private readonly publish: (type: string, data: unknown) => void,
    private readonly backend: ChatBackend = copilotBackend,
    private readonly throttleMs = 100,
  ) {}

  snapshot(): ChatState | undefined {
    return this.state;
  }

  /** Whether a chat is open (not ended) – a second one waits, like a second run. */
  get active(): boolean {
    return Boolean(this.state && this.state.status !== 'ended' && this.state.status !== 'failed');
  }

  /** Opens a session with the agent and sends the first prompt. Returns once the session is starting. */
  start(request: ChatStart): ChatState {
    if (this.active) {
      throw new HttpError(409, `The chat "${this.state!.title}" is still open. End it first.`);
    }
    const definition = agents[request.agent];
    if (!fs.existsSync(path.join(this.root, '.github', 'agents', `${definition.id}.agent.md`))) {
      throw new HttpError(404, `The agent ${definition.id} is not in .github/agents/.`);
    }
    if (request.libraryCases && !request.project) {
      throw new HttpError(400, 'Test cases are written for a project – choose one.');
    }
    const prompt =
      request.libraryCases && request.project
        ? libraryCasesPrompt(request.project, request.input?.trim() || 'a source I name – ask me first', {
            gherkin: request.gherkin === true,
            ...(request.ticket ? { ticket: request.ticket } : {}),
          })
        : agentPrompt(
            request.agent,
            { project: request.project, input: request.input },
            this.root,
            this.root,
          );

    this.calls.clear();
    this.pending.clear();
    this.nextItem = 1;
    this.state = {
      id: this.nextId++,
      agent: request.agent,
      title: request.libraryCases ? 'Generate test cases' : definition.title,
      ...(request.project ? { project: request.project.name } : {}),
      ...(request.ticket ? { ticket: request.ticket } : {}),
      status: 'starting',
      items: [],
    };
    const autoApprove: AutoApproveRules = loadAutoApproveRules(this.root);
    this.audit = AuditLog.start(this.root, {
      agent: definition.id,
      mode: 'studio',
      cova: this.version,
    });
    this.state.audit = path.relative(this.root, this.audit.file).split(path.sep).join('/');
    this.events = new GuardedEvents(this.view(), { root: this.root, autoApprove, audit: this.audit });
    this.project = request.project;
    const chat = this.state;

    void this.backend({
      agent: definition.id,
      cwd: this.root,
      version: this.version,
      events: this.events,
    }).then(
      (connection) => {
        if (this.state !== chat || chat.status === 'ended') {
          connection.close();
          return;
        }
        this.connection = connection;
        this.update({ sessionId: connection.session.sessionId });
        this.audit?.write('session-open', {
          sessionId: connection.session.sessionId,
        });
        void this.turn(prompt);
      },
      (error: unknown) => {
        this.audit?.write('session-end', { error: (error as Error).message });
        this.update({ status: 'failed', error: (error as Error).message });
      },
    );
    this.flush();
    return chat;
  }

  /** The tester's next message to the agent – only between turns. */
  send(text: string): void {
    if (!this.connection || this.state?.status !== 'idle') {
      throw new HttpError(409, 'The agent is not waiting for a message.');
    }
    void this.turn(text);
  }

  /** The answer to a permission request (`value` = option id) or a question (`content`, or `decline`). */
  answer(
    item: number,
    answer: { value?: string; content?: Record<string, unknown>; decline?: boolean },
  ): void {
    const pending = this.pending.get(item);
    if (!pending) {
      throw new HttpError(404, 'Nothing waits for this answer (any more).');
    }
    if (pending.kind === 'permission') {
      if (!answer.value || !pending.labels.has(answer.value)) {
        throw new HttpError(400, 'Choose one of the offered answers.');
      }
      this.pending.delete(item);
      this.setItem(item, { answer: pending.labels.get(answer.value) });
      pending.resolve(answer.value);
    } else {
      this.pending.delete(item);
      if (answer.decline || !answer.content) {
        this.setItem(item, { answer: 'declined' });
        pending.resolve({ action: 'decline' });
      } else {
        this.setItem(item, { answer: 'accepted' });
        pending.resolve({ action: 'accept', content: answer.content });
      }
    }
    if (this.pending.size === 0 && this.state?.status === 'waiting') {
      this.update({ status: 'working' });
    }
  }

  /** Stops the running turn; open questions are declined, permissions denied. */
  cancel(): void {
    this.answerAllWithNo();
    this.connection?.session.cancel();
  }

  /** Ends the session: closes the agent, writes the end of the audit log and offers the next step. */
  end(): ChatState | undefined {
    const chat = this.state;
    if (!chat || chat.status === 'ended') {
      return chat;
    }
    this.answerAllWithNo();
    this.connection?.session.cancel();
    this.connection?.close();
    this.connection = undefined;
    this.events?.flushText();
    const files = changedFiles(this.calls.values(), this.root);
    if (chat.status !== 'failed') {
      this.audit?.write('session-end', { changedFiles: files });
      recordAiChanges(this.root, agents[chat.agent].id, files);
    }
    this.update({
      status: chat.status === 'failed' ? 'failed' : 'ended',
      changedFiles: files,
      next: nextSteps(chat.agent, files, this.project),
    });
    return this.state;
  }

  dispose(): void {
    this.end();
    clearTimeout(this.timer);
  }

  private async turn(text: string): Promise<void> {
    const chat = this.state!;
    this.push({ kind: 'user', text });
    this.update({ status: 'working' });
    this.audit?.write('prompt', { text });
    let stopReason: StopReason;
    try {
      stopReason = await this.connection!.session.prompt(text);
    } catch (error) {
      if (this.state !== chat || chat.status === 'ended') {
        return;
      }
      this.events?.flushText();
      this.audit?.write('session-end', { error: (error as Error).message });
      this.update({ status: 'failed', error: (error as Error).message });
      this.connection?.close();
      this.connection = undefined;
      return;
    }
    if (this.state !== chat || this.state.status === 'ended') {
      return;
    }
    this.events?.flushText();
    this.audit?.write('turn-end', { stopReason });
    if (stopReason === 'cancelled') {
      this.push({ kind: 'warning', text: 'Stopped.' });
    } else if (stopReason !== 'end_turn') {
      this.push({ kind: 'warning', text: `The agent stopped (${stopReason}).` });
    }
    this.update({ status: 'idle' });
  }

  /** The page as the guard rails see it: what passes them is shown, permissions and questions wait for the page. */
  private view(): SessionEvents {
    return {
      text: (chunk) => {
        const items = this.state!.items;
        const last = items.at(-1);
        if (last?.kind === 'agent') {
          items[items.length - 1] = { ...last, text: last.text + chunk };
          this.changed();
        } else {
          this.push({ kind: 'agent', text: chunk });
        }
      },
      toolCall: (call) => {
        this.calls.set(call.toolCallId, call);
        this.push({ kind: 'tool', tool: chatTool(call, this.root) });
      },
      toolCallUpdate: (update) => {
        const defined = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined));
        const call = { ...this.calls.get(update.toolCallId), ...defined } as ToolCall;
        this.calls.set(call.toolCallId, call);
        const tool = chatTool(call, this.root);
        const items = this.state!.items;
        const index = items.findIndex((item) => item.kind === 'tool' && item.tool.id === call.toolCallId);
        if (index >= 0) {
          items[index] = { ...(items[index] as Extract<ChatItem, { kind: 'tool' }>), tool };
          this.changed();
        } else {
          this.push({ kind: 'tool', tool });
        }
      },
      permission: (request: PermissionRequest) =>
        new Promise<string | undefined>((resolve) => {
          const call = { ...this.calls.get(request.toolCall.toolCallId), ...request.toolCall };
          const choices = permissionChoices(request.options);
          const id = this.push({ kind: 'permission', tool: chatTool(call, this.root), choices });
          this.pending.set(id, {
            kind: 'permission',
            resolve,
            deny: denyOption(request.options),
            labels: new Map(choices.map((choice) => [choice.value, choice.label])),
          });
          this.update({ status: 'waiting' });
        }),
      elicit: (request: ElicitationRequest) =>
        new Promise<ElicitationResult>((resolve) => {
          const id = this.push({ kind: 'question', message: request.message, fields: formFields(request) });
          this.pending.set(id, { kind: 'question', resolve });
          this.update({ status: 'waiting' });
        }),
      warn: (message) => {
        this.push({ kind: 'warning', text: message });
      },
    };
  }

  private answerAllWithNo(): void {
    for (const [id, pending] of this.pending) {
      if (pending.kind === 'permission') {
        this.setItem(id, { answer: 'Denied (stopped)' });
        pending.resolve(pending.deny);
      } else {
        this.setItem(id, { answer: 'declined' });
        pending.resolve({ action: 'cancel' });
      }
    }
    this.pending.clear();
  }

  private push(item: DistributiveOmit<ChatItem, 'id'>): number {
    const id = this.nextItem++;
    this.state!.items.push({ ...item, id } as ChatItem);
    this.changed();
    return id;
  }

  private setItem(id: number, patch: Record<string, unknown>): void {
    const items = this.state!.items;
    const index = items.findIndex((item) => item.id === id);
    if (index >= 0) {
      items[index] = { ...items[index], ...patch } as ChatItem;
    }
    this.flush();
  }

  private update(patch: Partial<ChatState>): void {
    Object.assign(this.state!, patch);
    this.flush();
  }

  /** Text and steps stream in often – published at most every `throttleMs`. */
  private changed(): void {
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.throttleMs);
    }
  }

  private flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.publish('chat', this.state);
  }
}

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
