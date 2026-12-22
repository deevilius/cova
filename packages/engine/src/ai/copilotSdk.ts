import { randomUUID } from 'node:crypto';
import fs, { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { checkToolCall } from './guardrails.js';
import type {
  AgentSession,
  ElicitationRequest,
  PermissionOption,
  SessionEvents,
  StopReason,
  ToolCall,
} from './session.js';
import { frontMatterList, frontMatterText, parseFrontMatter } from '../commands/frontMatter.js';
import { CliError } from '../output.js';

/**
 * The AI session layer on the GitHub Copilot SDK (decision 0005). It maps the SDK onto COVA's own
 * vocabulary ({@link SessionEvents}, {@link ToolCall}), which `GuardedEvents`, the audit log, the terminal chat and the
 * Studio chat work with:
 *
 * - every permission request of the runtime (shell, write, read, URL, MCP …) goes through the guard rails and the
 *   tester; "approve for session/location/permanently" is never answered, only approve-once or reject;
 * - `onPreToolUse` checks every tool call against the hard rules before it runs – also those the runtime would
 *   run without asking;
 * - questions of the agent (`ask_user`, forms) go to the tester;
 * - the agents of `.github/agents` are passed as custom agents, the skills of `.github/skills` as skill roots.
 */

/** The answers cova offers for a permission request: allow once or deny – never "always". */
export const SDK_OPTIONS: PermissionOption[] = [
  { optionId: 'allow-once', name: 'Allow once', kind: 'allow_once' },
  { optionId: 'reject', name: 'Deny', kind: 'reject_once' },
];

/** The SDK's custom agent configuration (the fields cova sets). */
export interface SdkAgent {
  name: string;
  displayName?: string;
  description?: string;
  tools?: string[] | null;
  skills?: string[];
  prompt: string;
}

/** A COVA agent file (`.github/agents/<id>.agent.md`) as an SDK custom agent: front matter + instructions. */
export function loadAgent(root: string, id: string): SdkAgent {
  const file = path.join(root, '.github', 'agents', `${id}.agent.md`);
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    throw new CliError(`The agent ${id} is not in .github/agents/.`);
  }
  const parsed = parseFrontMatter(text);
  if (!parsed) {
    throw new CliError(`${path.relative(root, file)} has no front matter (name, description, tools).`);
  }
  const tools = frontMatterList(parsed.data, 'tools');
  const skills = frontMatterList(parsed.data, 'skills');
  const description = frontMatterText(parsed.data, 'description');
  return {
    name: frontMatterText(parsed.data, 'name') ?? id,
    ...(description ? { description } : {}),
    tools: tools.length > 0 ? tools : null,
    ...(skills.length > 0 ? { skills } : {}),
    prompt: parsed.body.trim(),
  };
}

const SHELL_TOOLS = /^(?:bash|powershell|pwsh|shell|sh|cmd|run_in_terminal|execute)$/i;
const EDIT_TOOLS =
  /^(?:edit|create|write|str_replace(?:_editor|_based_edit_tool)?|apply_patch|insert|delete|move|rename)$/i;
const READ_TOOLS = /^(?:view|read|read_file|cat|glob|grep|search|rg|list|ls|find)$/i;

/** The kind of a tool call for an SDK tool name: `execute`, `edit`, `read` or `other`. */
export function toolKind(toolName: string): string {
  if (SHELL_TOOLS.test(toolName)) {
    return 'execute';
  }
  if (EDIT_TOOLS.test(toolName)) {
    return 'edit';
  }
  return READ_TOOLS.test(toolName) ? 'read' : 'other';
}

function stringField(value: unknown, ...keys: string[]): string | undefined {
  if (!value || typeof value !== 'object') {
    return undefined;
  }
  for (const key of keys) {
    const field = (value as Record<string, unknown>)[key];
    if (typeof field === 'string' && field) {
      return field;
    }
  }
  return undefined;
}

/** A tool call (from `tool.execution_start` or `onPreToolUse`) for the guard rails and the chat. */
export function toolCallOf(call: {
  toolCallId?: string;
  toolName: string;
  toolTitle?: string;
  arguments?: unknown;
}): ToolCall {
  const kind = toolKind(call.toolName);
  const command = kind === 'execute' ? stringField(call.arguments, 'command', 'cmd', 'script') : undefined;
  const file = stringField(call.arguments, 'path', 'file_path', 'filePath', 'fileName', 'target_file');
  return {
    toolCallId: call.toolCallId ?? randomUUID(),
    title:
      command ?? (file ? `${call.toolTitle ?? call.toolName} ${file}` : (call.toolTitle ?? call.toolName)),
    kind,
    status: 'in_progress',
    ...(command !== undefined ? { rawInput: { command } } : { rawInput: call.arguments }),
    ...(file ? { locations: [{ path: file }] } : {}),
    ...(kind === 'edit' && file ? { content: [{ type: 'diff', path: file }] } : {}),
  };
}

/** The SDK's permission request (the fields cova reads). */
export interface SdkPermissionRequest {
  kind: string;
  toolCallId?: string;
  intention?: string;
  fullCommandText?: string;
  fileName?: string;
  diff?: string;
  newFileContents?: string;
  fileEdits?: Array<{
    before?: { path: string; content: string };
    after?: { path: string; content: string };
  }>;
  path?: string;
  url?: string;
  serverName?: string;
  toolName?: string;
  warning?: string;
}

/** "Read file: a.ts" – the runtime's intention, with the subject when the intention does not name it yet. */
function about(intention: string, subject: string | undefined): string {
  return !subject || intention.includes(subject) ? intention : `${intention}: ${subject}`;
}

/** A title with paths relative to the repository: "Viewing file packages/cli/src/a.ts" instead of "C:\\…". */
export function relativeTitle(title: string, root: string): string {
  const prefix = `${root.replace(/\\/g, '/').replace(/\/$/, '')}/`.toLowerCase();
  return title
    .split(/(\s+)/)
    .map((word) => {
      const file = word.replace(/\\/g, '/');
      return file.toLowerCase().startsWith(prefix) ? file.slice(prefix.length) : word;
    })
    .join('');
}

/** A permission request as a tool call: a shell command, an edit with its diff, a read, a URL … */
export function toolCallOfPermission(request: SdkPermissionRequest): ToolCall {
  const id = request.toolCallId ?? randomUUID();
  const intention = request.intention ?? request.kind;
  switch (request.kind) {
    case 'shell':
      return {
        toolCallId: id,
        kind: 'execute',
        title: request.fullCommandText ?? intention,
        rawInput: { command: request.fullCommandText ?? '' },
      };
    case 'write': {
      const edits = request.fileEdits?.length
        ? request.fileEdits.map((edit) => ({
            type: 'diff',
            path: (edit.after ?? edit.before)!.path,
            oldText: edit.before ? edit.before.content : null,
            newText: edit.after?.content ?? '',
          }))
        : [
            {
              type: 'diff',
              path: request.fileName ?? '',
              oldText: request.newFileContents !== undefined ? null : undefined,
              newText: request.newFileContents ?? request.diff ?? '',
            },
          ];
      return {
        toolCallId: id,
        kind: edits.some((edit) => edit.newText === '' && edit.oldText) ? 'delete' : 'edit',
        title: about(intention, request.fileName ?? edits[0]!.path),
        content: edits,
        locations: edits.map((edit) => ({ path: edit.path })),
      };
    }
    case 'read':
      return {
        toolCallId: id,
        kind: 'read',
        title: about(intention, request.path),
        locations: request.path ? [{ path: request.path }] : [],
      };
    case 'url':
      return { toolCallId: id, kind: 'fetch', title: about(intention, request.url) };
    case 'mcp':
      return {
        toolCallId: id,
        kind: 'other',
        title: `${request.serverName ?? 'MCP'} · ${request.toolName ?? intention}`,
      };
    default:
      // memory, custom tools, extensions, workflows … – a person decides, with what the runtime says about it
      return { toolCallId: id, kind: 'other', title: `${request.kind}: ${intention}` };
  }
}

/** The agent's question (`ask_user`) as a form with one field – choices as a selection. */
export function userInputForm(
  question: string,
  choices: string[] | undefined,
  freeform: boolean,
): ElicitationRequest {
  return {
    sessionId: '',
    mode: 'form',
    message: question,
    requestedSchema: {
      type: 'object',
      properties: {
        answer:
          choices?.length && !freeform
            ? { type: 'string', title: question, enum: choices }
            : {
                type: 'string',
                title: question,
                ...(choices?.length ? { description: `e.g. ${choices.join(' / ')}` } : {}),
              },
      },
      required: ['answer'],
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// The backend

/** Loads the SDK – an optional dependency: undefined where it is not installed (e.g. not yet in Nexus). */
export async function loadSdk(): Promise<typeof import('@github/copilot-sdk') | undefined> {
  try {
    return await import('@github/copilot-sdk');
  } catch {
    return undefined;
  }
}

export const SDK_INSTALL_HINT =
  'npm install in the repository root (Nexus must serve @github/copilot-sdk and its platform package), or set COPILOT_CLI_PATH';

/** The SDK is not installed or its runtime does not start: there is no chat, only `--print` or `--handover`. */
export class SdkUnavailable extends CliError {
  constructor(message: string) {
    super(
      `${message} Try: ${SDK_INSTALL_HINT}. "cova doctor --setup" checks it; "cova ai … --print" gives you the ` +
        'prompt for Copilot Chat.',
    );
    this.name = 'SdkUnavailable';
  }
}

/** Whether the Copilot SDK is installed and has a runtime: its platform package, or `COPILOT_CLI_PATH`. */
export function copilotSdkState(
  env: NodeJS.ProcessEnv = process.env,
  resolve: (id: string) => string = createRequire(import.meta.url).resolve,
): 'ready' | 'no-runtime' | 'missing' {
  const found = (id: string) => {
    try {
      resolve(id);
      return true;
    } catch {
      return false;
    }
  };
  if (!found('@github/copilot-sdk')) {
    return 'missing';
  }
  return (env.COPILOT_CLI_PATH && existsSync(env.COPILOT_CLI_PATH)) ||
    found(`@github/copilot-sdk-${process.platform}-${process.arch}/package.json`)
    ? 'ready'
    : 'no-runtime';
}

export interface SdkSessionOptions {
  agent: string;
  cwd: string;
  version: string;
  events: SessionEvents;
  /** Copilot runtime to use instead of the SDK's own (`COPILOT_CLI_PATH`); must speak the SDK's protocol. */
  runtimePath?: string;
  /** A maintenance session: guard-rail files are asked, not refused (the always-protected ones stay refused). */
  maintain?: boolean;
  /** Model for the session, e.g. from `COVA_AI_MODEL`; the runtime's default otherwise. */
  model?: string;
}

/** How long one turn may take before it is reported as stuck (the agent keeps its work). */
const TURN_TIMEOUT_MS = 4 * 60 * 60_000;

/**
 * Opens a session with a COVA agent on the Copilot SDK. Throws {@link SdkUnavailable} when the SDK is missing
 * or the runtime does not start.
 */
export async function openSdkSession(
  options: SdkSessionOptions,
): Promise<{ session: AgentSession; close(): void }> {
  const sdk = await loadSdk();
  if (!sdk) {
    throw new SdkUnavailable('The GitHub Copilot SDK (@github/copilot-sdk) is not installed.');
  }
  const { cwd, events } = options;
  const agent = loadAgent(cwd, options.agent);
  const skills = path.join(cwd, '.github', 'skills');
  const runtimePath = options.runtimePath ?? process.env.COPILOT_CLI_PATH;
  const client = new sdk.CopilotClient({
    ...(runtimePath ? { connection: sdk.RuntimeConnection.forStdio({ path: runtimePath }) } : {}),
    workingDirectory: cwd,
    clientInfo: { applicationName: 'cova', applicationVersion: options.version },
  });
  try {
    await client.start();
  } catch (error) {
    await client.stop().catch(() => undefined);
    throw new SdkUnavailable(`The Copilot runtime did not start: ${(error as Error).message}.`);
  }

  const started = new Set<string>();
  let sessionId = '';

  const session = await client
    .createSession({
      workingDirectory: cwd,
      streaming: true,
      customAgents: [agent],
      agent: agent.name,
      ...(fs.existsSync(skills) ? { skillDirectories: [skills] } : {}),
      ...(options.model ? { model: options.model } : {}),
      onPermissionRequest: async (request) => {
        const call = toolCallOfPermission(request as SdkPermissionRequest);
        call.title = relativeTitle(call.title ?? '', cwd);
        const chosen = await events.permission({ sessionId, toolCall: call, options: SDK_OPTIONS });
        return chosen === 'allow-once' ? { kind: 'approve-once' } : { kind: 'reject' };
      },
      onUserInputRequest: async (request) => {
        const result = await events.elicit({
          ...userInputForm(request.question, request.choices, request.allowFreeform !== false),
          sessionId,
        });
        const answer = result.action === 'accept' ? String(result.content.answer ?? '') : '';
        return { answer, wasFreeform: !request.choices?.includes(answer) };
      },
      onElicitationRequest: async (context) => {
        const result = await events.elicit({
          sessionId,
          mode: context.mode ?? 'form',
          message: context.message,
          ...(context.requestedSchema
            ? { requestedSchema: context.requestedSchema as ElicitationRequest['requestedSchema'] }
            : {}),
        });
        return result.action === 'accept'
          ? {
              action: 'accept',
              content: result.content as Record<string, string | number | boolean | string[]>,
            }
          : { action: result.action };
      },
      hooks: {
        // the hard rules before every tool call – also the ones the runtime would run without asking
        onPreToolUse: async (input) => {
          const call = toolCallOf({
            toolCallId: input.toolCallId,
            toolName: input.toolName,
            arguments: input.toolArgs,
          });
          const verdict = checkToolCall(call, cwd, { maintain: options.maintain });
          if (!verdict.allowed) {
            // through the guarded events: they refuse it without asking, warn and write it to the audit log
            await events.permission({ sessionId, toolCall: call, options: SDK_OPTIONS });
            return { permissionDecision: 'deny', permissionDecisionReason: verdict.reason };
          }
          return undefined;
        },
      },
    })
    .catch(async (error: Error) => {
      await client.stop().catch(() => undefined);
      throw new CliError(`Copilot could not open a session with ${options.agent}: ${error.message}`);
    });
  sessionId = session.sessionId;

  session.on((event) => {
    switch (event.type) {
      case 'assistant.message_delta':
        if (!event.agentId) {
          events.text(event.data.deltaContent);
        }
        break;
      case 'tool.execution_start': {
        if (event.agentId) {
          break;
        }
        started.add(event.data.toolCallId);
        const call = toolCallOf({
          toolCallId: event.data.toolCallId,
          toolName: event.data.toolName,
          ...(event.data.toolTitle ? { toolTitle: event.data.toolTitle } : {}),
          arguments: event.data.arguments,
        });
        events.toolCall({ ...call, title: relativeTitle(call.title ?? '', cwd) });
        break;
      }
      case 'tool.execution_complete': {
        if (!started.has(event.data.toolCallId)) {
          break;
        }
        const edits = event.data.fileEdits ?? [];
        events.toolCallUpdate({
          toolCallId: event.data.toolCallId,
          status: event.data.success ? 'completed' : 'failed',
          ...(edits.length > 0 ? { content: edits.map((edit) => ({ type: 'diff', path: edit.path })) } : {}),
        });
        break;
      }
      case 'session.error':
        events.warn(`Copilot: ${(event.data as { message?: string }).message ?? 'error'}`);
        break;
    }
  });

  let cancelled = false;
  const close = () => {
    void session
      .disconnect()
      .catch(() => undefined)
      .finally(() => void client.stop().catch(() => undefined));
  };
  return {
    close,
    session: {
      sessionId,
      async prompt(text): Promise<StopReason> {
        cancelled = false;
        try {
          await session.sendAndWait({ prompt: text }, TURN_TIMEOUT_MS);
          return cancelled ? 'cancelled' : 'end_turn';
        } catch (error) {
          if (cancelled) {
            return 'cancelled';
          }
          throw new CliError(`Copilot: ${(error as Error).message}`);
        }
      },
      cancel() {
        cancelled = true;
        void session.abort().catch(() => undefined);
      },
    },
  };
}
