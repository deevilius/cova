import { spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { createRedactor, type Redactor } from '@comdirect-qa/cova-core';

/** Where the audit logs of AI sessions are kept (git-ignored, like everything under target/). */
export const AUDIT_DIR = path.join('target', 'ai-audit');

/** Longest text kept per entry (prompts, agent messages); the rest is cut and marked. */
const MAX_TEXT = 20_000;

/** The hash before the first entry of a log. */
export const GENESIS = '0'.repeat(64);

export interface AuditEntry {
  seq: number;
  time: string;
  event: string;
  [field: string]: unknown;
  /** SHA-256 of the previous line – a changed, removed or inserted line breaks the chain. */
  prev: string;
  /** SHA-256 of this entry without `hash`. */
  hash: string;
}

export function entryHash(entry: Omit<AuditEntry, 'hash'>): string {
  return createHash('sha256').update(JSON.stringify(entry)).digest('hex');
}

/** Cuts long strings and redacts everything that may hold a secret or a bank identifier. */
function prepare(value: unknown, redact: Redactor): unknown {
  const redacted = redact(value);
  const cut = (item: unknown): unknown => {
    if (typeof item === 'string') {
      return item.length > MAX_TEXT
        ? `${item.slice(0, MAX_TEXT)} … [${item.length - MAX_TEXT} characters cut]`
        : item;
    }
    if (Array.isArray(item)) {
      return item.map(cut);
    }
    if (item && typeof item === 'object') {
      return Object.fromEntries(
        Object.entries(item)
          .filter(([, field]) => field !== undefined)
          .map(([key, field]) => [key, cut(field)]),
      );
    }
    return item;
  };
  return cut(redacted);
}

/**
 * The audit log of one AI session: one JSON line per event (prompt, agent message, tool call, permission and who
 * decided it, result, end), redacted, append-only and chained by SHA-256, so `cova ai audit` detects a changed,
 * removed or inserted line. The chain shows tampering; it does not prevent it – keep copies centrally if needed.
 */
export class AuditLog {
  private seq = 0;
  private prev = GENESIS;

  private constructor(
    readonly file: string,
    private readonly redact: Redactor,
    private readonly now: () => Date,
  ) {}

  /** Starts a new log for a session of `agent` and writes its first entry. */
  static start(
    root: string,
    start: { agent: string; mode: string; [field: string]: unknown },
    options: { now?: () => Date; redactValues?: string[]; user?: string } = {},
  ): AuditLog {
    const now = options.now ?? (() => new Date());
    const stamp = now().toISOString().replace(/[:.]/g, '-');
    const file = path.join(
      root,
      AUDIT_DIR,
      `${stamp}-${start.agent}-${randomBytes(3).toString('hex')}.jsonl`,
    );
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const log = new AuditLog(
      file,
      createRedactor({ values: options.redactValues, bankIdentifiers: true }),
      now,
    );
    log.write('session-start', { ...start, user: options.user ?? gitUser(root), cwd: root });
    return log;
  }

  write(event: string, data: Record<string, unknown> = {}): void {
    try {
      const fields = prepare(data, this.redact) as Record<string, unknown>;
      const entry: Omit<AuditEntry, 'hash'> = {
        seq: ++this.seq,
        time: this.now().toISOString(),
        event,
        ...fields,
        prev: this.prev,
      };
      const hash = entryHash(entry);
      fs.appendFileSync(this.file, `${JSON.stringify({ ...entry, hash })}\n`, { flag: 'a' });
      this.prev = hash;
    } catch {
      // the audit must never break a session; a missing line shows up as a broken chain or a missing end
    }
  }
}

function gitUser(root: string): string {
  const result = spawnSync('git', ['config', 'user.name'], { cwd: root, encoding: 'utf8' });
  return result.status === 0 && result.stdout.trim() ? result.stdout.trim() : 'unknown';
}

/** The SHA-256 of a text – for prompts that go elsewhere (hand-over, check) and must still be traceable. */
export function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

export interface AuditCheck {
  file: string;
  entries: number;
  ok: boolean;
  /** What is wrong, with the line number. */
  problem?: string;
  /** The session ended (a `session-end` line) – a missing end means a crash or a cut log. */
  ended: boolean;
}

/** Checks the hash chain of one log. */
export function verifyAuditLog(file: string): AuditCheck {
  const lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean);
  let prev = GENESIS;
  let ended = false;
  for (const [index, line] of lines.entries()) {
    const fail = (problem: string): AuditCheck => ({
      file,
      entries: lines.length,
      ok: false,
      problem: `line ${index + 1}: ${problem}`,
      ended,
    });
    let entry: AuditEntry;
    try {
      entry = JSON.parse(line) as AuditEntry;
    } catch {
      return fail('not JSON');
    }
    const { hash, ...rest } = entry;
    if (entry.seq !== index + 1) {
      return fail(`sequence ${String(entry.seq)} instead of ${index + 1} (a line was removed or inserted)`);
    }
    if (entry.prev !== prev) {
      return fail('does not continue the previous line (a line was removed, inserted or changed)');
    }
    if (entryHash(rest) !== hash) {
      return fail('content does not match its hash (the line was changed)');
    }
    ended ||= entry.event === 'session-end';
    prev = hash;
  }
  return { file, entries: lines.length, ok: true, ended };
}

/** All logs of the repository, oldest first. */
export function auditLogs(root: string): string[] {
  const dir = path.join(root, AUDIT_DIR);
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .filter((file) => file.endsWith('.jsonl'))
        .sort()
        .map((file) => path.join(dir, file))
    : [];
}

/**
 * `cova ai audit [<file>]` – checks the hash chain of every AI session log (or one) and lists them. Exit code 1
 * when a log was changed, so a CI job or a reviewer can rely on it.
 */
export function runAuditCheck(root: string, file: string | undefined, print = console.log): number {
  const files = file ? [path.resolve(file)] : auditLogs(root);
  if (files.length === 0) {
    print(`No AI session logs in ${AUDIT_DIR} yet.`);
    return 0;
  }
  let broken = 0;
  for (const log of files) {
    const check = fs.existsSync(log)
      ? verifyAuditLog(log)
      : { file: log, entries: 0, ok: false, problem: 'missing', ended: false };
    const name = path.relative(root, log);
    if (check.ok) {
      print(
        `✔ ${name} – ${check.entries} entries${check.ended ? '' : ' (no session end: crashed or still running)'}`,
      );
    } else {
      broken += 1;
      print(`✘ ${name} – ${check.problem}`);
    }
  }
  print(
    broken === 0
      ? `${files.length} log(s), chains intact.`
      : `${broken} of ${files.length} log(s) were changed after they were written.`,
  );
  return broken === 0 ? 0 : 1;
}

/**
 * The files cova ai sessions changed and that are not committed yet (`target/ai-audit/pending.json`). The git
 * hooks of `scripts/ai-trailer.mjs` read it: a commit with such a file gets an `AI-Assisted: <agent>` trailer.
 */
export const PENDING_FILE = path.join(AUDIT_DIR, 'pending.json');

export function recordAiChanges(root: string, agent: string, files: string[]): void {
  if (files.length === 0) {
    return;
  }
  const file = path.join(root, PENDING_FILE);
  let pending: { version: 1; files: Record<string, string[]> } = { version: 1, files: {} };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8')) as { files?: Record<string, string[]> };
    pending = { version: 1, files: data.files ?? {} };
  } catch {
    // no list yet
  }
  for (const changed of files) {
    pending.files[changed] = [...new Set([...(pending.files[changed] ?? []), agent])].sort();
  }
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(pending, null, 2)}\n`);
  } catch {
    // marking commits must never break a session
  }
}
