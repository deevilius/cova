/**
 * The vocabulary between an agent session and COVA: what the agent does, asks and answers. The Copilot SDK is mapped
 * onto it (`copilotSdk.ts`), so the guard rails, the audit log and both chats know nothing of the SDK.
 */

/** A step of the agent; an update carries only what changed. */
export interface ToolCall {
  toolCallId: string;
  title?: string;
  kind?: string;
  status?: 'pending' | 'in_progress' | 'completed' | 'failed';
  locations?: { path: string; line?: number }[];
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

/** What a chat (terminal or Studio) does with the agent's output and questions. */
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
