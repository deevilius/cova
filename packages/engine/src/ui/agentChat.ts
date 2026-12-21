import path from 'node:path';

import {
  AcpUnavailable,
  type AgentSession,
  type ElicitationRequest,
  type ElicitationResult,
  type PermissionOption,
  type PermissionRequest,
  type SessionEvents,
  type StopReason,
  type ToolCall,
} from '../acp/session.js';
import { AuditLog, recordAiChanges } from '../acp/audit.js';
import { type AutoApproveRules, isAutoApproved, loadAutoApproveRules } from '../acp/autoApprove.js';
import { GuardedEvents } from '../acp/guardrails.js';
import { type AgentConnection, openAgentConnection } from '../ai/backend.js';
import { type Prompts, loadPrompts } from './prompts.js';
import { style, symbols } from './theme.js';

// ---------------------------------------------------------------------------------------------------------------
// Pure helpers (unit-tested)

/** The choices cova offers for a permission request: allow once or deny – never "always", which Copilot stores. */
export function permissionChoices(options: PermissionOption[]): { value: string; label: string }[] {
  const allow = options.find((option) => option.kind === 'allow_once');
  const deny = options.find((option) => option.kind === 'reject_once');
  const choices = [
    ...(allow ? [{ value: allow.optionId, label: 'Allow once' }] : []),
    ...(deny ? [{ value: deny.optionId, label: 'Deny' }] : []),
  ];
  return choices.length > 0
    ? choices
    : options
        .filter((option) => !option.kind.endsWith('_always'))
        .map((option) => ({ value: option.optionId, label: option.name }));
}

/** The option that means "no" – used for Esc. */
export function denyOption(options: PermissionOption[]): string | undefined {
  return options.find((option) => option.kind.startsWith('reject'))?.optionId;
}

export interface FormField {
  name: string;
  kind: 'select' | 'confirm' | 'text' | 'number';
  message: string;
  hint?: string;
  options?: string[];
  initial?: unknown;
  required: boolean;
}

/** One prompt per property of the requested schema; a single field carries the agent's question itself. */
export function formFields(request: ElicitationRequest): FormField[] {
  const properties = Object.entries(request.requestedSchema?.properties ?? {});
  const required = new Set(request.requestedSchema?.required ?? []);
  return properties.map(([name, property]) => {
    const label = property.title ?? name;
    const kind: FormField['kind'] = property.enum
      ? 'select'
      : property.type === 'boolean'
        ? 'confirm'
        : property.type === 'number' || property.type === 'integer'
          ? 'number'
          : 'text';
    return {
      name,
      kind,
      message: properties.length === 1 && request.message ? request.message : label,
      hint:
        properties.length === 1 && request.message ? (property.description ?? label) : property.description,
      options: property.enum,
      initial: property.default,
      required: required.has(name),
    };
  });
}

/** The agent's Markdown, readable in a terminal: `**bold**` and `code` get colours, the rest stays as it is. */
export function formatAgentText(text: string): string {
  return text
    .trim()
    .replace(/\*\*([^*\n]+)\*\*/g, (_, bold: string) => style.bold(bold))
    .replace(/`([^`\n]+)`/g, (_, code: string) => style.cyan(code));
}

/** A tool call in one line, cut to the terminal width. */
export function toolLabel(
  call: Pick<ToolCall, 'title' | 'kind'>,
  width = process.stdout.columns ?? 100,
): string {
  const label = (call.title ?? call.kind ?? 'Working').replace(/\s+/g, ' ').trim();
  const max = Math.max(20, width - 10);
  return label.length > max ? `${label.slice(0, max - 1)}…` : label;
}

/** The files of one edit (Copilot reports them as `diff` content, other agents as `locations`), from the root. */
export function editedFiles(call: ToolCall, root: string): string[] {
  const paths = [
    ...(call.content ?? []).filter((item) => item.type === 'diff' && item.path).map((item) => item.path!),
    ...(call.locations ?? []).map((location) => location.path),
  ];
  return [
    ...new Set(
      paths.map((file) =>
        (path.isAbsolute(file) ? path.relative(root, file) : file).split(path.sep).join('/'),
      ),
    ),
  ];
}

/** Files the agent changed, as paths from the repository root. */
export function changedFiles(calls: Iterable<ToolCall>, root: string): string[] {
  const files = new Set<string>();
  for (const call of calls) {
    if (call.kind === 'edit' && call.status === 'completed') {
      editedFiles(call, root).forEach((file) => files.add(file));
    }
  }
  return [...files].sort();
}

/** The shell command of a tool call, if it is one. */
export function shellCommand(call: ToolCall): string | undefined {
  if (call.kind !== 'execute') {
    return undefined;
  }
  const raw = call.rawInput as { command?: unknown } | undefined;
  return typeof raw?.command === 'string' ? raw.command : call.title;
}

/** The terminal bell – so a waiting question is noticed even when the window is in the background. */
const BELL = '\u0007';

// ---------------------------------------------------------------------------------------------------------------
// The view of one session in the terminal

type Spinner = ReturnType<Prompts['spinner']>;

/** Renders the agent's text, tool steps, permission requests and questions with @clack/prompts. */
export class ChatView implements SessionEvents {
  private spinner: Spinner | undefined;
  private buffer = '';
  readonly calls = new Map<string, ToolCall>();

  constructor(
    private readonly p: Prompts,
    private readonly onInterrupt: () => void,
    private readonly options: {
      /** Repository root – for the paths of changed files. */
      root?: string;
      /** Commands allowed without asking (the read-only exploration commands of `.vscode/settings.json`). */
      autoApprove?: AutoApproveRules;
      /** Rings the bell when the tester must answer. */
      bell?: () => void;
    } = {},
  ) {}

  /** Rings the terminal bell (only on a terminal). */
  ring(): void {
    (this.options.bell ?? (() => process.stdout.isTTY && process.stdout.write(BELL)))();
  }

  text(chunk: string): void {
    this.buffer += chunk;
    if (!this.spinner) {
      this.spin('Thinking');
    }
  }

  toolCall(call: ToolCall): void {
    this.flush();
    this.calls.set(call.toolCallId, call);
    this.spin(toolLabel(call));
  }

  toolCallUpdate(update: ToolCall): void {
    const defined = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined));
    const call = { ...this.calls.get(update.toolCallId), ...defined } as ToolCall;
    this.calls.set(call.toolCallId, call);
    if (call.status === 'completed' || call.status === 'failed') {
      this.flush();
      this.stopSpinner();
      const ok = call.status === 'completed';
      const files = call.kind === 'edit' ? editedFiles(call, this.options.root ?? process.cwd()) : [];
      const label = files.length > 0 ? `Edited ${files.join(', ')}` : toolLabel(call);
      this.p.log.message(style.dim(toolLabel({ title: label })), {
        symbol: ok ? style.green(symbols.ok) : style.red(symbols.fail),
      });
      this.spin('Thinking');
    } else if (call.title) {
      this.spin(toolLabel(call));
    }
  }

  async permission(request: PermissionRequest): Promise<string | undefined> {
    this.flush();
    this.stopSpinner();
    const call = { ...this.calls.get(request.toolCall.toolCallId), ...request.toolCall };
    const command = shellCommand(call);
    const allow = request.options.find((option) => option.kind === 'allow_once');
    if (command && allow && this.options.autoApprove && isAutoApproved(command, this.options.autoApprove)) {
      this.spin(toolLabel(call));
      return allow.optionId;
    }
    this.ring();
    const choice = await this.p.select({
      message: `${style.yellow(symbols.warn)} The agent wants to ${call.kind === 'edit' ? 'change' : 'run'}: ${style.bold(toolLabel(call))}`,
      options: permissionChoices(request.options),
    });
    this.spin('Working');
    return this.p.isCancel(choice) ? denyOption(request.options) : choice;
  }

  async elicit(request: ElicitationRequest): Promise<ElicitationResult> {
    this.flush();
    this.stopSpinner();
    const fields = formFields(request);
    this.ring();
    if (fields.length > 1 && request.message) {
      this.p.log.info(request.message);
    }
    const content: Record<string, unknown> = {};
    for (const field of fields) {
      const value = await this.ask(field);
      if (this.p.isCancel(value)) {
        this.spin('Thinking');
        return { action: 'cancel' };
      }
      content[field.name] = value;
    }
    this.spin('Thinking');
    return { action: 'accept', content };
  }

  warn(message: string): void {
    this.flush();
    this.stopSpinner();
    this.p.log.warn(message);
  }

  /** Ends a turn: prints what is left of the agent's text. */
  endTurn(stopReason: StopReason): void {
    this.flush();
    this.stopSpinner();
    if (stopReason === 'cancelled') {
      this.p.log.warn('Stopped.');
    } else if (stopReason !== 'end_turn') {
      this.p.log.warn(`The agent stopped (${stopReason}).`);
    }
  }

  private ask(field: FormField): Promise<unknown> {
    const message = field.hint ? `${field.message} ${style.dim(`(${field.hint})`)}` : field.message;
    switch (field.kind) {
      case 'select':
        return this.p.select({
          message,
          options: field.options!.map((option) => ({ value: option, label: option })),
          initialValue: field.initial as string | undefined,
        });
      case 'confirm':
        return this.p.confirm({ message, initialValue: field.initial as boolean | undefined });
      case 'number':
        return this.p
          .text({
            message,
            validate: (value) => (value && Number.isNaN(Number(value)) ? 'A number, please' : undefined),
          })
          .then((value) => (typeof value === 'string' ? Number(value) : value));
      default:
        return this.p.text({
          message,
          defaultValue: typeof field.initial === 'string' ? field.initial : undefined,
          validate: (value) => (field.required && !value?.trim() ? 'Required' : undefined),
        });
    }
  }

  private flush(): void {
    if (this.buffer.trim()) {
      this.stopSpinner();
      this.p.log.message(formatAgentText(this.buffer), { symbol: style.accent(symbols.section) });
    }
    this.buffer = '';
  }

  private spin(message: string): void {
    if (this.spinner && !this.spinner.isCancelled) {
      this.spinner.message(message);
      return;
    }
    this.spinner = this.p.spinner({ onCancel: this.onInterrupt, cancelMessage: 'Stopping …' });
    this.spinner.start(message);
  }

  stopSpinner(): void {
    this.spinner?.clear();
    this.spinner = undefined;
  }
}

// ---------------------------------------------------------------------------------------------------------------
// The session loop

export interface ChatRequest {
  /** Custom agent id, e.g. `cova-explorer`. */
  agent: string;
  title: string;
  firstPrompt: string;
  workspaceRoot: string;
  version: string;
  copilot: { command: string; args: string[] };
  /** A maintenance session (`cova ai … --maintain`), with the branch it runs on. */
  maintain?: { branch: string };
}

export interface ChatResult {
  sessionId?: string;
  changedFiles: string[];
}

/**
 * Talks to a COVA agent inside the terminal – on the Copilot SDK, or Copilot CLI over ACP (see `ai/backend.ts`): the agent's text and steps appear here, its permission
 * requests and questions are cova prompts, and the tester answers until they are done. Throws
 * {@link AcpUnavailable} before anything happened when Copilot has no ACP mode.
 */
export async function runAgentChat(request: ChatRequest): Promise<ChatResult> {
  const p = await loadPrompts();
  const maintain = request.maintain;
  if (maintain) {
    p.log.warn(
      [
        style.bold(`Maintenance session on branch ${maintain.branch}`),
        'The agent may change guard-rail files: rules, skills, agents, environments, hooks, scripts, guard rails.',
        'Each such change is asked – never auto-approved. .env files, the audit log, files outside the repository and',
        'ways around the hooks stay closed. Commit on this branch and merge it through a reviewed pull request.',
      ].join('\n'),
    );
    const start = await p.confirm({ message: 'Start the maintenance session?', initialValue: false });
    if (p.isCancel(start) || !start) {
      p.outro('Maintenance session not started.');
      return { changedFiles: [] };
    }
  }
  let connection: AgentConnection | undefined;
  let session: AgentSession | undefined;
  let interrupts = 0;
  const interrupt = () => {
    interrupts += 1;
    if (interrupts === 1) {
      session?.cancel();
    } else {
      connection?.close();
    }
  };
  const autoApprove = loadAutoApproveRules(request.workspaceRoot);
  const view = new ChatView(p, interrupt, { root: request.workspaceRoot, autoApprove });
  const audit = AuditLog.start(request.workspaceRoot, {
    agent: request.agent,
    mode: maintain ? 'maintain' : 'chat',
    cova: request.version,
    ...(maintain ? { branch: maintain.branch } : {}),
  });
  // the guard rails sit in front of the view: hard refusals first, then auto-approve, then the tester
  const events = new GuardedEvents(view, {
    root: request.workspaceRoot,
    autoApprove,
    audit,
    maintain: Boolean(maintain),
  });
  // Ctrl+C while no spinner is running (e.g. the agent is between steps): same as on the spinner
  const onSigint = () => interrupt();

  p.intro(`${style.accent(symbols.section)} ${style.bold(request.title)} ${style.dim(`– ${request.agent}`)}`);
  try {
    connection = await openAgentConnection({
      agent: request.agent,
      cwd: request.workspaceRoot,
      version: request.version,
      events,
      maintain: Boolean(maintain),
    });
    session = connection.session;
    audit.write('session-open', { sessionId: session.sessionId, backend: connection.backend });
    let message: string | undefined = request.firstPrompt;
    p.log.message(style.dim(message), { symbol: style.dim(symbols.info) });
    while (message) {
      interrupts = 0;
      process.on('SIGINT', onSigint);
      let stopReason: StopReason;
      audit.write('prompt', { text: message });
      try {
        stopReason = await session.prompt(message);
      } finally {
        process.removeListener('SIGINT', onSigint);
      }
      events.flushText();
      audit.write('turn-end', { stopReason });
      view.endTurn(stopReason);
      view.ring();
      const reply = await p.text({
        message: 'Your answer to the agent',
        placeholder: 'empty = done',
      });
      message = p.isCancel(reply) || !reply?.trim() || reply.trim() === '/done' ? undefined : reply.trim();
    }
  } catch (error) {
    view.stopSpinner();
    if (!(error instanceof AcpUnavailable) && interrupts > 1) {
      p.log.warn('Session ended.');
    } else {
      throw error;
    }
  } finally {
    connection?.close();
  }

  const files = changedFiles(view.calls.values(), request.workspaceRoot);
  events.flushText();
  audit.write('session-end', { changedFiles: files });
  recordAiChanges(request.workspaceRoot, maintain ? `${request.agent} (maintenance)` : request.agent, files);
  p.outro(
    [
      files.length > 0 ? `Changed: ${files.map((file) => style.cyan(file)).join(', ')}` : 'No files changed.',
      session ? style.dim(`Continue in Copilot: copilot --resume=${session.sessionId}`) : '',
    ]
      .filter(Boolean)
      .join('\n'),
  );
  return { sessionId: session?.sessionId, changedFiles: files };
}
