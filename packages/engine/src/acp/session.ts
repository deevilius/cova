import { CliError } from '../output.js';
import { AcpConnection } from './connection.js';

/** A tool call as ACP reports it (`tool_call` / `tool_call_update`); only the fields cova uses. */
export interface ToolCall {
  toolCallId: string;
  title?: string;
  kind?: string;
  status?: 'pending' | 'in_progress' | 'completed' | 'failed';
  locations?: { path: string; line?: number }[];
  /** For edits: `{ type: 'diff', path }` per changed file. */
  /** What the call works on; edits carry a diff (`oldText` is null for a new file). */
  content?: { type?: string; path?: string; oldText?: string | null; newText?: string }[];
  rawInput?: unknown;
}

export interface PermissionOption {
  optionId: string;
  name: string;
  kind: 'allow_once' | 'allow_always' | 'reject_once' | 'reject_always' | string;
}

export interface PermissionRequest {
  sessionId: string;
  toolCall: ToolCall;
  options: PermissionOption[];
}

export interface SchemaProperty {
  type?: string;
  title?: string;
  description?: string;
  enum?: string[];
  default?: unknown;
}

export interface ElicitationRequest {
  sessionId: string;
  mode: string;
  message: string;
  requestedSchema?: { type?: string; properties?: Record<string, SchemaProperty>; required?: string[] };
}

export type ElicitationResult =
  { action: 'accept'; content: Record<string, unknown> } | { action: 'decline' | 'cancel' };

interface ConfigOption {
  id: string;
  currentValue?: string;
  options?: { value: string; name?: string }[];
}

interface SessionUpdate extends Omit<Partial<ToolCall>, 'content'> {
  sessionUpdate: string;
  /** A text chunk (`agent_message_chunk`), or the diffs of a tool call. */
  content?: { type?: string; text?: string } | ToolCall['content'];
  configOptions?: ConfigOption[];
}

/** What the TUI does with the agent's output and questions. */
export interface SessionEvents {
  text(chunk: string): void;
  toolCall(call: ToolCall): void;
  toolCallUpdate(call: ToolCall): void;
  /** The chosen `optionId`, or undefined to cancel. */
  permission(request: PermissionRequest): Promise<string | undefined>;
  elicit(request: ElicitationRequest): Promise<ElicitationResult>;
  warn(message: string): void;
}

export type StopReason = 'end_turn' | 'max_tokens' | 'max_turn_requests' | 'refusal' | 'cancelled' | string;

export interface AgentSession {
  sessionId: string;
  prompt(text: string): Promise<StopReason>;
  /** Stops the running turn; the prompt then ends with `cancelled`. */
  cancel(): void;
}

/** Copilot could not be started in ACP mode (e.g. too old): the caller falls back to the terminal hand-over. */
export class AcpUnavailable extends CliError {
  constructor(message: string) {
    super(message);
    this.name = 'AcpUnavailable';
  }
}

const AUTOPILOT = /#autopilot$/;
const AGENT_MODE = /#agent$/;
export const INITIALIZE_TIMEOUT_MS = 30_000;

/**
 * Opens an ACP session with a COVA custom agent: tells Copilot that a person drives it (`interactive`) and that
 * cova answers questions as forms; makes sure the agent is selected and the mode never becomes Autopilot.
 */
export async function openAgentSession(
  connection: AcpConnection,
  {
    agent,
    cwd,
    version,
    events,
    initializeTimeoutMs = INITIALIZE_TIMEOUT_MS,
  }: { agent: string; cwd: string; version: string; events: SessionEvents; initializeTimeoutMs?: number },
): Promise<AgentSession> {
  let sessionId = '';

  connection.handle('session/request_permission', async (params) => {
    const optionId = await events.permission(params as PermissionRequest);
    return { outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } };
  });
  connection.handle('elicitation/create', (params) => events.elicit(params as ElicitationRequest));

  connection.onNotification((method, params) => {
    const { sessionId: forSession, update } = (params ?? {}) as {
      sessionId?: string;
      update?: SessionUpdate;
    };
    if (method !== 'session/update' || !update || (sessionId && forSession !== sessionId)) {
      return;
    }
    switch (update.sessionUpdate) {
      case 'agent_message_chunk':
        if (
          update.content &&
          !Array.isArray(update.content) &&
          update.content.type === 'text' &&
          update.content.text
        ) {
          events.text(update.content.text);
        }
        break;
      case 'tool_call':
        events.toolCall(update as ToolCall);
        break;
      case 'tool_call_update':
        events.toolCallUpdate(update as ToolCall);
        break;
      case 'config_option_update':
        void keepOutOfAutopilot(update.configOptions);
        break;
    }
  });

  async function keepOutOfAutopilot(options: ConfigOption[] | undefined): Promise<void> {
    const mode = options?.find((option) => option.id === 'mode');
    const agentMode = mode?.options?.find((option) => AGENT_MODE.test(option.value));
    if (mode?.currentValue && AUTOPILOT.test(mode.currentValue) && agentMode) {
      events.warn('Copilot switched to Autopilot – cova switched it back, so every command still asks you.');
      await connection
        .request('session/set_config_option', { sessionId, configId: 'mode', value: agentMode.value })
        .catch(() => undefined);
    }
  }

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      connection.request('initialize', {
        protocolVersion: 1,
        clientInfo: { name: 'cova', version },
        clientCapabilities: {
          fs: { readTextFile: false, writeTextFile: false },
          terminal: false,
          elicitation: { form: {} },
          _meta: { 'github.com/copilot': { interactive: true } },
        },
      }),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('no answer')), initializeTimeoutMs);
      }),
    ]);
  } catch (error) {
    throw new AcpUnavailable(
      `GitHub Copilot CLI did not start in ACP mode (${error instanceof Error ? error.message : String(error)}). ` +
        'Update it with "copilot update".',
    );
  } finally {
    clearTimeout(timer);
  }

  const created = await connection.request<{ sessionId: string; configOptions?: ConfigOption[] }>(
    'session/new',
    { cwd, mcpServers: [] },
  );
  sessionId = created.sessionId;

  const agentOption = created.configOptions?.find((option) => option.id === 'agent');
  if (agentOption && agentOption.currentValue !== agent) {
    if (!agentOption.options?.some((option) => option.value === agent)) {
      throw new CliError(
        `Copilot does not know the agent ${agent}. Is .github/agents/${agent}.agent.md there?`,
      );
    }
    await connection.request('session/set_config_option', { sessionId, configId: 'agent', value: agent });
  }
  await keepOutOfAutopilot(created.configOptions);

  return {
    sessionId,
    async prompt(text) {
      const result = await connection.request<{ stopReason: StopReason }>('session/prompt', {
        sessionId,
        prompt: [{ type: 'text', text }],
      });
      return result.stopReason;
    },
    cancel() {
      connection.notify('session/cancel', { sessionId });
    },
  };
}
