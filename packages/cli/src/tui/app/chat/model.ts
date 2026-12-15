import type { ElicitationRequest, PermissionRequest, StopReason, ToolCall } from '../../../acp/session.js';
import path from 'node:path';

import { stripAnsi } from '../../../ui/theme.js';
import { type DiffLine, diffLines } from './markdown.js';
import {
  changedFiles,
  denyOption,
  editedFiles,
  type FormField,
  formFields,
  permissionChoices,
  toolLabel,
} from '../../../ui/agentChat.js';

/** A line of the conversation. */
export type ChatEntry =
  | { kind: 'you'; text: string }
  | { kind: 'agent'; text: string }
  | { kind: 'step'; id: string; label: string; status: 'running' | 'done' | 'failed' }
  | { kind: 'note'; text: string; tone: 'info' | 'warn' | 'error' };

/** What the chat waits for from the tester. */
export type ChatAsk =
  | {
      kind: 'permission';
      /** "change" for file edits, else "run". */
      action: 'change' | 'run';
      label: string;
      choices: { value: string; label: string }[];
      /** The answer for Esc and Ctrl+C. */
      deny?: string;
      /** What an edit would change, per file (paths from the repository root). */
      changes?: FileChange[];
    }
  | { kind: 'form'; message: string; fields: FormField[] }
  | { kind: 'reply' };

export interface FileChange {
  file: string;
  lines: DiffLine[];
}

const text = (value: unknown): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * The changes an edit would make: the diffs ACP sends with the call, or else what the input of a typical edit tool
 * says (`old_str` / `new_str`, or the whole `content` of a new file).
 */
export function changesOf(call: ToolCall, root: string): FileChange[] {
  const relative = (file: string) =>
    (path.isAbsolute(file) ? path.relative(root, file) : file).replaceAll('\\', '/');
  const diffs = (call.content ?? []).filter(
    (item) => item.type === 'diff' && item.path && item.newText !== undefined,
  );
  if (diffs.length > 0) {
    return diffs.map((item) => ({
      file: relative(item.path!),
      lines: diffLines(item.oldText ?? '', item.newText ?? ''),
    }));
  }
  const input = (call.rawInput ?? {}) as Record<string, unknown>;
  const file = text(input.path) ?? text(input.file_path) ?? text(input.filePath);
  const after = text(input.new_str) ?? text(input.newString) ?? text(input.content) ?? text(input.file_text);
  if (!file || after === undefined) {
    return [];
  }
  return [
    { file: relative(file), lines: diffLines(text(input.old_str) ?? text(input.oldString) ?? '', after) },
  ];
}

export interface ChatState {
  phase: 'starting' | 'working' | 'waiting' | 'ended';
  /** What the agent does right now, e.g. "Thinking" or the title of a step. */
  activity?: string;
  entries: ChatEntry[];
  calls: Record<string, ToolCall>;
  ask?: ChatAsk;
  sessionId?: string;
  /** Files the agent changed (from the repository root) – known once the chat ended. */
  changedFiles: string[];
  error?: string;
}

/** Labels are kept whole; the screen cuts them to its width. */
const WIDE = 1000;

export const initialChat = (prompt: string): ChatState => ({
  phase: 'starting',
  activity: 'Starting GitHub Copilot CLI',
  entries: [{ kind: 'you', text: prompt }],
  calls: {},
  changedFiles: [],
});

export function addText(state: ChatState, chunk: string): ChatState {
  const last = state.entries.at(-1);
  const entries =
    last?.kind === 'agent'
      ? [...state.entries.slice(0, -1), { ...last, text: last.text + chunk }]
      : [...state.entries, { kind: 'agent' as const, text: chunk }];
  return { ...state, entries, activity: 'Thinking' };
}

export function startStep(state: ChatState, call: ToolCall): ChatState {
  const label = toolLabel(call, WIDE);
  return {
    ...state,
    calls: { ...state.calls, [call.toolCallId]: call },
    entries: [...state.entries, { kind: 'step', id: call.toolCallId, label, status: 'running' }],
    activity: label,
  };
}

/** A step got an update: its title, or that it is done (edits then name their files). */
export function updateStep(state: ChatState, update: ToolCall, root: string): ChatState {
  const defined = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined));
  const call = { ...state.calls[update.toolCallId], ...defined } as ToolCall;
  const finished = call.status === 'completed' || call.status === 'failed';
  const files = finished && call.kind === 'edit' ? editedFiles(call, root) : [];
  const label = files.length > 0 ? `Edited ${files.join(', ')}` : toolLabel(call, WIDE);
  const status: 'running' | 'done' | 'failed' =
    call.status === 'completed' ? 'done' : call.status === 'failed' ? 'failed' : 'running';
  const known = state.entries.some((entry) => entry.kind === 'step' && entry.id === call.toolCallId);
  const entries: ChatEntry[] = known
    ? state.entries.map((entry) =>
        entry.kind === 'step' && entry.id === call.toolCallId ? { ...entry, label, status } : entry,
      )
    : [...state.entries, { kind: 'step' as const, id: call.toolCallId, label, status }];
  return {
    ...state,
    calls: { ...state.calls, [call.toolCallId]: call },
    entries,
    activity: finished ? 'Thinking' : label,
  };
}

export function addNote(state: ChatState, text: string, tone: 'info' | 'warn' | 'error' = 'info'): ChatState {
  return { ...state, entries: [...state.entries, { kind: 'note', text, tone }] };
}

export function started(state: ChatState, sessionId: string): ChatState {
  return { ...state, phase: 'working', sessionId, activity: 'Thinking' };
}

/** A turn of the agent ended: say why if it did not just finish, then wait for the tester. */
export function endTurn(state: ChatState, stopReason: StopReason): ChatState {
  const ended =
    stopReason === 'cancelled'
      ? addNote(state, 'Stopped.', 'warn')
      : stopReason !== 'end_turn'
        ? addNote(state, `The agent stopped (${stopReason}).`, 'warn')
        : state;
  return { ...ended, phase: 'waiting', activity: undefined, ask: { kind: 'reply' } };
}

/** The tester answered the agent: the next turn starts. */
export function sendReply(state: ChatState, text: string): ChatState {
  return {
    ...state,
    phase: 'working',
    ask: undefined,
    activity: 'Thinking',
    entries: [...state.entries, { kind: 'you', text }],
  };
}

export function askPermission(state: ChatState, request: PermissionRequest, root = ''): ChatState {
  const call = { ...state.calls[request.toolCall.toolCallId], ...request.toolCall };
  const changes = call.kind === 'edit' ? changesOf(call, root) : [];
  return {
    ...state,
    ask: {
      kind: 'permission',
      action: call.kind === 'edit' ? 'change' : 'run',
      label: toolLabel(call, WIDE),
      choices: permissionChoices(request.options),
      deny: denyOption(request.options),
      ...(changes.length > 0 ? { changes } : {}),
    },
  };
}

export function askForm(state: ChatState, request: ElicitationRequest): ChatState {
  return { ...state, ask: { kind: 'form', message: request.message, fields: formFields(request) } };
}

export function answered(state: ChatState): ChatState {
  return { ...state, ask: undefined };
}

/** The chat is over: the files the agent changed, and an error if it ended with one. */
export function endChat(state: ChatState, root: string, error?: string): ChatState {
  const withError = error ? addNote(state, error, 'error') : state;
  return {
    ...withError,
    phase: 'ended',
    ask: undefined,
    activity: undefined,
    error,
    changedFiles: changedFiles(Object.values(state.calls), root),
  };
}

/** Breaks text into lines of at most `width` visible characters, at spaces where possible. */
export function wrapText(text: string, width: number): string[] {
  const max = Math.max(10, width);
  return text.split('\n').flatMap((line) => {
    const lines: string[] = [];
    let rest = line.trimEnd();
    while (stripAnsi(rest).length > max) {
      const plain = stripAnsi(rest);
      const space = plain.lastIndexOf(' ', max);
      const cut = space > max / 3 ? space : max;
      // only plain text is wrapped (colours are added afterwards), so plain and coloured positions are the same
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut).trimStart();
    }
    lines.push(rest);
    return lines;
  });
}
