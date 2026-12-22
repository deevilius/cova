import path from 'node:path';

import { type AutoApproveRules, isAutoApproved } from './autoApprove.js';
import type { AuditLog } from './audit.js';
import type {
  ElicitationRequest,
  ElicitationResult,
  PermissionOption,
  PermissionRequest,
  SessionEvents,
  ToolCall,
} from './session.js';
import { editedFiles, shellCommand } from './toolCalls.js';

/**
 * Files that restrict the agents themselves: their rules, the auto-approve list, the environments with their
 * `ai` level, the git hooks, the guard rails and the audit log. An agent in `cova ai` never changes them – a
 * person does, reviewed through CODEOWNERS. Patterns are relative to the repository root; `**` is any depth.
 */
export const PROTECTED_PATHS = [
  '.github/**',
  '.vscode/**',
  '.husky/**',
  '.claude/**',
  '.playwright/**',
  'projects/*/environments/**',
  'packages/comdirect/src/environments.ts',
  'packages/comdirect/src/numberedEnvironments.ts',
  'packages/engine/src/ai/**',
  'packages/server/src/chat.ts',
  'packages/engine/src/browser/**',
  'packages/engine/src/commands/browser.ts',
  'packages/core/src/config/schema.ts',
  'packages/core/src/config/aiAccess.ts',
  'packages/core/src/config/environmentCatalog.ts',
  'packages/core/src/reporting/redact.ts',
  'requirements/catalog.md',
  'cova.rules.ts',
  'rules/**',
  'projects/*/cova.rules.ts',
  'projects/*/rules/**',
  'packages/core/src/rules/**',
  'packages/engine/src/rules.ts',
  'scripts/**',
  'eslint.config.mjs',
  'eslint/**',
  'target/ai-audit/**',
  '**/.env',
  '**/.env.*',
];

function toRegExp(pattern: string): RegExp {
  const source = pattern
    .split('/')
    .map((part) => (part === '**' ? '.*' : part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*')))
    .join('/')
    .replace(/\.\*\//g, '(?:.*/)?')
    .replace(/\/\.\*$/, '(?:/.*)?');
  return new RegExp(`^${source}$`, 'i');
}

const protectedPatterns = PROTECTED_PATHS.map(toRegExp);

/** A path from the repository root (forward slashes), or undefined when it lies outside the repository. */
export function repositoryRelative(file: string, root: string): string | undefined {
  const relative = path.relative(root, path.resolve(root, file));
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    return undefined;
  }
  return relative.split(path.sep).join('/');
}

/** Documents the variables of the environments (names only) – the one `.env*` file agents may write. */
const ENV_EXAMPLE = /(?:^|\/)\.env\.example$/i;

export function isProtectedPath(file: string): boolean {
  return !ENV_EXAMPLE.test(file) && protectedPatterns.some((pattern) => pattern.test(file));
}

/**
 * Guard-rail files that stay closed in a maintenance session too: secrets and the audit log of the session itself.
 */
export const ALWAYS_PROTECTED_PATHS = ['target/ai-audit/**', '**/.env', '**/.env.*'];
const alwaysProtectedPatterns = ALWAYS_PROTECTED_PATHS.map(toRegExp);

function isAlwaysProtected(file: string): boolean {
  return !ENV_EXAMPLE.test(file) && alwaysProtectedPatterns.some((pattern) => pattern.test(file));
}

/** Commands that only read – they may name a protected file (e.g. `git diff .github/`), the rest may not. */
const READ_ONLY_COMMAND =
  /^(?:cat|type|less|more|head|tail|grep|rg|ls|dir|find|wc|diff|git (?:diff|log|show|status|blame)|Get-Content|Select-String|Get-ChildItem|npx (?:--no-install )?cova (?:list|env|doctor))\b/i;

/** Parts of a "read-only" command that write after all: redirection, tee, find -delete/-exec, sed -i. */
const WRITES = /[>]|\btee\b|\s-delete\b|\s-exec\b|\s-i\b|Out-File|Set-Content|Add-Content/i;

/** Ways around the git hooks or the guard rails, wherever they appear in a command line. */
const BYPASS: { pattern: RegExp; reason: string }[] = [
  { pattern: /--no-verify\b|\bgit\b[^;&|]*\bcommit\b[^;&|]*\s-n(?:\s|$)/, reason: 'skips the git hooks' },
  { pattern: /\bHUSKY\s*=\s*0\b|\$env:HUSKY\b/i, reason: 'switches the git hooks off' },
  { pattern: /\bcore\.hooksPath\b/i, reason: 'changes where git looks for hooks' },
  {
    pattern: /(?:^|[\s;&|(])(?:npx\s+(?:--no-install\s+)?)?playwright-cli\b/,
    reason: 'drives the browser without the guard rails – use "npx cova browser"',
  },
  { pattern: /\bcopilot\b.*--(?:allow-all|allow-tool|yolo)\b/i, reason: 'starts Copilot without asking' },
];

/**
 * `allowed` with `guardRail`: only in a maintenance session – the call changes a guard-rail file, so the tester
 * decides it (never auto-approve).
 */
export type GuardrailVerdict = { allowed: true; guardRail?: string } | { allowed: false; reason: string };

export interface GuardrailMode {
  /**
   * A maintenance session (`cova ai … --maintain`): guard-rail files may be changed with the tester's OK each
   * time. Secrets, the audit log, files outside the repository and the bypasses stay closed.
   */
  maintain?: boolean;
}

/** The hard rules for one tool call: they apply before any auto-approval and before the tester is asked. */
export function checkToolCall(
  call: ToolCall,
  root: string,
  { maintain = false }: GuardrailMode = {},
): GuardrailVerdict {
  const guarded = (file: string, refusal: string): GuardrailVerdict =>
    maintain && !isAlwaysProtected(file)
      ? { allowed: true, guardRail: file }
      : { allowed: false, reason: refusal };
  let guardRail: string | undefined;
  const command = shellCommand(call);
  if (command !== undefined) {
    const lines = command
      .split(/&&|\|\||;|\||\r?\n/)
      .map((part) => part.trim())
      .filter(Boolean);
    for (const { pattern, reason } of BYPASS) {
      if (pattern.test(command)) {
        return { allowed: false, reason: `The command ${reason}.` };
      }
    }
    for (const part of lines) {
      const named = protectedMention(part);
      if (named && !(READ_ONLY_COMMAND.test(part) && !WRITES.test(part))) {
        const verdict = guarded(
          named,
          `The command touches ${named}, a guard-rail file that only a person changes.`,
        );
        if (!verdict.allowed) {
          return verdict;
        }
        guardRail ??= named;
      }
    }
    return guardRail ? { allowed: true, guardRail } : { allowed: true };
  }

  const files = [
    ...(call.content ?? []).filter((item) => item.path).map((item) => item.path!),
    ...(call.locations ?? []).map((location) => location.path),
  ];
  const changes = call.kind === 'edit' || call.kind === 'delete' || call.kind === 'move' || hasDiff(call);
  if (!changes) {
    return { allowed: true };
  }
  for (const file of files.length > 0 ? files : editedFiles(call, root)) {
    const relative = repositoryRelative(file, root);
    if (relative === undefined) {
      return { allowed: false, reason: `${file} is outside the repository.` };
    }
    if (isProtectedPath(relative)) {
      const verdict = guarded(
        relative,
        `${relative} is a guard-rail file (rules, environments, hooks, audit) that only a person changes.`,
      );
      if (!verdict.allowed) {
        return verdict;
      }
      guardRail ??= relative;
    }
  }
  return guardRail ? { allowed: true, guardRail } : { allowed: true };
}

const SECRET_FILE = /(?:^|\/)\.env(?:\.(?!example$)[^/]*)?$/i;

/**
 * A read of files inside the repository that holds no secrets – the runtime of the Copilot SDK asks for such reads.
 * `.env` files (except `.env.example`) and reads outside the repository
 * still go to the tester.
 */
export function isRepositoryRead(call: ToolCall, root: string): boolean {
  const files = (call.locations ?? []).map((location) => location.path);
  return (
    call.kind === 'read' &&
    shellCommand(call) === undefined &&
    !hasDiff(call) &&
    files.length > 0 &&
    files.every((file) => {
      const relative = repositoryRelative(file, root);
      return relative !== undefined && !SECRET_FILE.test(relative);
    })
  );
}

function hasDiff(call: ToolCall): boolean {
  return (call.content ?? []).some((item) => item.type === 'diff');
}

/** The first protected path a command line names, e.g. `.github/agents/x.md`. */
function protectedMention(commandPart: string): string | undefined {
  for (const token of commandPart.split(/\s+/)) {
    const cleaned = token
      .replace(/^['"(]+|['"),]+$/g, '')
      .replace(/\\/g, '/')
      .replace(/^\.\//, '');
    if (cleaned && isProtectedPath(cleaned.replace(/\/$/, '/x'))) {
      return cleaned;
    }
  }
  return undefined;
}

/** The "allow once" option; never "allow always", which Copilot would store for later sessions. */
function onceOption(options: PermissionOption[], kind: 'allow' | 'reject'): string | undefined {
  return options.find((option) => option.kind === `${kind}_once`)?.optionId;
}

export interface GuardrailOptions extends GuardrailMode {
  root: string;
  autoApprove: AutoApproveRules;
  audit?: AuditLog;
}

/**
 * The guard rails of `cova ai` around the screen that shows a session (`view`): every permission request is
 * checked against the hard rules first (a refusal needs no answer and cannot be overridden from the chat), then
 * against the auto-approve list, and only then the tester is asked. An "always" answer is turned into "once".
 * Everything – prompts, steps, decisions and who made them – goes to the audit log.
 */
export class GuardedEvents implements SessionEvents {
  private readonly calls = new Map<string, ToolCall>();
  private pendingText = '';

  constructor(
    private readonly view: SessionEvents,
    private readonly options: GuardrailOptions,
  ) {}

  /** Writes what the agent said since the last step (called before steps, questions and at the end of a turn). */
  flushText(): void {
    if (this.pendingText.trim()) {
      this.options.audit?.write('agent-message', { text: this.pendingText });
    }
    this.pendingText = '';
  }

  text(chunk: string): void {
    this.pendingText += chunk;
    this.view.text(chunk);
  }

  toolCall(call: ToolCall): void {
    this.flushText();
    this.calls.set(call.toolCallId, call);
    this.options.audit?.write('tool-call', describeCall(call, this.options.root));
    this.view.toolCall(call);
  }

  toolCallUpdate(update: ToolCall): void {
    const defined = Object.fromEntries(Object.entries(update).filter(([, value]) => value !== undefined));
    const call = { ...this.calls.get(update.toolCallId), ...defined } as ToolCall;
    this.calls.set(call.toolCallId, call);
    if (call.status === 'completed' || call.status === 'failed') {
      this.options.audit?.write('tool-result', {
        id: call.toolCallId,
        status: call.status,
        files: call.kind === 'edit' ? editedFiles(call, this.options.root) : undefined,
      });
    }
    this.view.toolCallUpdate(update);
  }

  async permission(request: PermissionRequest): Promise<string | undefined> {
    this.flushText();
    const call = { ...this.calls.get(request.toolCall.toolCallId), ...request.toolCall };
    const record = (
      decidedBy: 'guardrail' | 'auto-approve' | 'tester',
      optionId?: string,
      reason?: string,
      guardRail?: string,
    ) => {
      const option = request.options.find((candidate) => candidate.optionId === optionId);
      this.options.audit?.write('permission', {
        ...describeCall(call, this.options.root),
        decidedBy,
        outcome: !option ? 'cancelled' : option.kind.startsWith('allow') ? 'allowed' : 'denied',
        reason,
        ...(guardRail ? { guardRail, maintenance: true } : {}),
      });
      return optionId;
    };

    const verdict = checkToolCall(call, this.options.root, { maintain: this.options.maintain });
    if (!verdict.allowed) {
      this.view.warn(`Guard rail: ${verdict.reason} Refused without asking.`);
      return record('guardrail', onceOption(request.options, 'reject'), verdict.reason);
    }
    const command = shellCommand(call);
    const allow = onceOption(request.options, 'allow');
    if (verdict.guardRail) {
      // maintenance: a guard-rail change is always the tester's decision, never auto-approved
      this.view.warn(
        `Maintenance: this changes the guard-rail file ${verdict.guardRail} – check it before you allow it.`,
      );
    } else if (command && allow && isAutoApproved(command, this.options.autoApprove)) {
      return record('auto-approve', allow);
    } else if (allow && isRepositoryRead(call, this.options.root)) {
      return record('auto-approve', allow, 'read inside the repository');
    }
    let answer = await this.view.permission(request);
    const chosen = request.options.find((option) => option.optionId === answer);
    if (chosen?.kind.endsWith('_always')) {
      answer = onceOption(request.options, chosen.kind.startsWith('allow') ? 'allow' : 'reject') ?? answer;
    }
    return record('tester', answer, undefined, verdict.guardRail);
  }

  async elicit(request: ElicitationRequest): Promise<ElicitationResult> {
    this.flushText();
    const result = await this.view.elicit(request);
    this.options.audit?.write('question', { message: request.message, answer: result });
    return result;
  }

  warn(message: string): void {
    this.options.audit?.write('warning', { message });
    this.view.warn(message);
  }
}

function describeCall(call: ToolCall, root: string): Record<string, unknown> {
  const command = shellCommand(call);
  return {
    id: call.toolCallId,
    kind: call.kind,
    title: call.title,
    ...(command !== undefined ? { command } : {}),
    ...(call.kind === 'edit' ? { files: editedFiles(call, root) } : {}),
  };
}
