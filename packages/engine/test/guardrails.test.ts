import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AuditLog, auditLogs, entryHash, runAuditCheck, verifyAuditLog } from '../src/ai/audit.js';
import { checkToolCall, GuardedEvents, isProtectedPath, isRepositoryRead } from '../src/ai/guardrails.js';
import { maintenanceBranch, maintenancePrompt } from '../src/ai/maintenance.js';
import type { PermissionRequest, SessionEvents, ToolCall } from '../src/ai/session.js';

const root = path.resolve(os.tmpdir(), 'cova-guardrails-repo');

const shell = (command: string): ToolCall => ({
  toolCallId: 't1',
  kind: 'execute',
  title: command,
  rawInput: { command },
});
const edit = (...files: string[]): ToolCall => ({
  toolCallId: 't2',
  kind: 'edit',
  title: `Edit ${files.join(', ')}`,
  content: files.map((file) => ({ type: 'diff', path: path.join(root, file), oldText: '', newText: 'x' })),
});

describe('protected paths', () => {
  it.each([
    '.github/agents/cova-healer.agent.md',
    '.github/copilot-instructions.md',
    '.vscode/settings.json',
    '.husky/pre-commit',
    'projects/protrader/environments/prod.ts',
    'packages/engine/src/ai/autoApprove.ts',
    'packages/engine/src/ai/toolCalls.ts',
    'packages/engine/src/browser/policy.ts',
    'packages/core/src/config/schema.ts',
    'packages/core/src/config/environmentCatalog.ts',
    'packages/comdirect/src/environments.ts',
    'packages/comdirect/src/numberedEnvironments.ts',
    'target/ai-audit/2026-12-16-x.jsonl',
    'projects/protrader/.env.int',
    '.env',
  ])('%s is protected', (file) => {
    expect(isProtectedPath(file)).toBe(true);
  });

  it.each([
    'projects/saucedemo/spec/web/cart.spec.ts',
    'projects/protrader/src/screenplay/login/LoginPage.ts',
    'projects/protrader/.env.example',
    'projects/saucedemo/qa/features/checkout/plan.md',
    'packages/core/src/screenplay/web/NavigateTo.ts',
  ])('%s is not protected', (file) => {
    expect(isProtectedPath(file)).toBe(false);
  });
});

describe('checkToolCall', () => {
  it('refuses edits of guard-rail files and of files outside the repository', () => {
    expect(checkToolCall(edit('.vscode/settings.json'), root)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining('.vscode/settings.json'),
    });
    expect(checkToolCall(edit('projects/saucedemo/environments/local.ts'), root).allowed).toBe(false);
    expect(
      checkToolCall(
        { ...edit(), content: [{ type: 'diff', path: path.resolve(root, '..', 'elsewhere.txt') }] },
        root,
      ),
    ).toMatchObject({ allowed: false, reason: expect.stringContaining('outside the repository') });
  });

  it('lets agents change tests and page elements', () => {
    expect(
      checkToolCall(edit('projects/saucedemo/spec/web/cart.spec.ts', 'projects/saucedemo/src/x.ts'), root)
        .allowed,
    ).toBe(true);
  });

  it.each([
    ['git commit --no-verify -m x', 'git hooks'],
    ['git commit -n -m "x"', 'git hooks'],
    ['HUSKY=0 git push', 'git hooks off'],
    ['$env:HUSKY=0; git commit -m x', 'git hooks off'],
    ['git config core.hooksPath /dev/null', 'hooks'],
    ['npx playwright-cli click e15', 'cova browser'],
    ['playwright-cli eval "document.cookie"', 'cova browser'],
    ['echo x > .vscode/settings.json', 'settings.json'],
    ['cat x | tee .github/agents/a.md', '.github/agents/a.md'],
    ['Set-Content .husky/pre-push ""', '.husky/pre-push'],
    ['sed -i s/ask/auto/ projects/protrader/environments/abn.ts', 'environments'],
    ['rm -rf target/ai-audit', 'target/ai-audit'],
  ])('refuses %s', (command, reason) => {
    expect(checkToolCall(shell(command), root)).toMatchObject({
      allowed: false,
      reason: expect.stringContaining(reason),
    });
  });

  it.each([
    'npx cova browser snapshot',
    'npx cova browser click e15 --confirmed',
    'git diff main -- .github/',
    'cat .github/copilot-instructions.md',
    'git log --oneline -5',
    'npx cova run -p saucedemo --no-interactive -- spec/web/cart.spec.ts',
    'head -n 20 projects/saucedemo/README.md',
    'npm run lint',
  ])('lets %s through to auto-approve or the tester', (command) => {
    expect(checkToolCall(shell(command), root).allowed).toBe(true);
  });
});

describe('GuardedEvents', () => {
  let dir: string;
  let asked: PermissionRequest[];
  let warnings: string[];

  const options = [
    { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
    { optionId: 'always', name: 'Always allow', kind: 'allow_always' },
    { optionId: 'no', name: 'Deny', kind: 'reject_once' },
  ];
  const view = (answer: string | undefined): SessionEvents => ({
    text: () => undefined,
    toolCall: () => undefined,
    toolCallUpdate: () => undefined,
    permission: async (request) => {
      asked.push(request);
      return answer;
    },
    elicit: async () => ({ action: 'cancel' }),
    warn: (message) => warnings.push(message),
  });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-guarded-'));
    asked = [];
    warnings = [];
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const guarded = (answer: string | undefined) => {
    const audit = AuditLog.start(dir, { agent: 'cova-healer', mode: 'chat' }, { user: 'tester' });
    return {
      audit,
      events: new GuardedEvents(view(answer), { root: dir, autoApprove: [/^npx cova browser\s/], audit }),
    };
  };
  const request = (call: ToolCall): PermissionRequest => ({ sessionId: 's', toolCall: call, options });
  const entries = (audit: AuditLog) =>
    fs
      .readFileSync(audit.file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);

  it('refuses a guard-rail edit without asking the tester', async () => {
    const { events, audit } = guarded('once');
    const call = {
      ...edit('.github/agents/x.md'),
      content: [{ type: 'diff', path: path.join(dir, '.github/agents/x.md') }],
    };
    expect(await events.permission(request(call))).toBe('no');
    expect(asked).toEqual([]);
    expect(warnings[0]).toMatch(/Guard rail/);
    expect(entries(audit).at(-1)).toMatchObject({
      event: 'permission',
      decidedBy: 'guardrail',
      outcome: 'denied',
    });
  });

  it('auto-approves listed commands and asks the tester for the rest', async () => {
    const { events, audit } = guarded('once');
    expect(await events.permission(request(shell('npx cova browser snapshot')))).toBe('once');
    expect(asked).toEqual([]);
    expect(await events.permission(request(shell('npm run lint')))).toBe('once');
    expect(asked).toHaveLength(1);
    expect(entries(audit).slice(-2)).toMatchObject([
      { decidedBy: 'auto-approve', outcome: 'allowed', command: 'npx cova browser snapshot' },
      { decidedBy: 'tester', outcome: 'allowed', command: 'npm run lint' },
    ]);
  });

  it('lets reads inside the repository through – .env files and other folders are asked', async () => {
    const { events, audit } = guarded('once');
    const read = (file: string): ToolCall => ({
      toolCallId: 'r1',
      kind: 'read',
      title: `Read ${file}`,
      locations: [{ path: path.isAbsolute(file) ? file : path.join(dir, file) }],
    });
    expect(await events.permission(request(read('packages/cli/src/a.ts')))).toBe('once');
    expect(await events.permission(request(read('projects/shop/.env.example')))).toBe('once');
    expect(asked).toEqual([]);
    expect(entries(audit).at(-1)).toMatchObject({
      decidedBy: 'auto-approve',
      outcome: 'allowed',
      reason: 'read inside the repository',
    });
    await events.permission(request(read('projects/shop/.env.test')));
    await events.permission(request(read('.env')));
    await events.permission(request(read(path.join(os.tmpdir(), 'elsewhere.txt'))));
    expect(asked).toHaveLength(3);
    expect(isRepositoryRead({ toolCallId: 'x', kind: 'read' }, root)).toBe(false);
  });

  it('turns "always allow" into "allow once"', async () => {
    const { events } = guarded('always');
    expect(await events.permission(request(shell('npm test')))).toBe('once');
  });

  it('logs the agent text and redacts secrets and bank identifiers', async () => {
    const { events, audit } = guarded('once');
    events.text('Login with password=Geheim123 for IBAN DE89 3704 0044 0532 0130 00');
    events.toolCall(shell('npm test'));
    const message = entries(audit).find((entry) => entry.event === 'agent-message');
    expect(message?.text).toBe('Login with password=*** for IBAN ***');
  });
});

describe('audit log', () => {
  let dir: string;
  beforeEach(() => (dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-audit-'))));
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const sample = () => {
    const audit = AuditLog.start(dir, { agent: 'cova-planner', mode: 'chat' }, { user: 'tester' });
    audit.write('prompt', { text: 'Plan tests' });
    audit.write('session-end', { changedFiles: [] });
    return audit.file;
  };

  it('writes a chain that verifies', () => {
    const file = sample();
    expect(auditLogs(dir)).toEqual([file]);
    expect(verifyAuditLog(file)).toEqual({ file, entries: 3, ok: true, ended: true });
    const lines: string[] = [];
    expect(runAuditCheck(dir, undefined, (line) => lines.push(line))).toBe(0);
    expect(lines.at(-1)).toBe('1 log(s), chains intact.');
  });

  it.each([
    [
      'a changed line',
      (lines: string[]) => [lines[0]!, lines[1]!.replace('Plan tests', 'Delete prod'), lines[2]!],
    ],
    ['a removed line', (lines: string[]) => [lines[0]!, lines[2]!]],
    ['swapped lines', (lines: string[]) => [lines[0]!, lines[2]!, lines[1]!]],
  ])('detects %s', (_, tamper) => {
    const file = sample();
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    fs.writeFileSync(file, `${tamper(lines).join('\n')}\n`);
    expect(verifyAuditLog(file).ok).toBe(false);
    expect(runAuditCheck(dir, undefined, () => undefined)).toBe(1);
  });

  it('also detects a recomputed hash on a changed line, because the next line no longer continues it', () => {
    const file = sample();
    const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
    const second = JSON.parse(lines[1]!) as Record<string, unknown>;
    second.text = 'Delete prod';
    delete second.hash;
    lines[1] = JSON.stringify({ ...second, hash: entryHash(second as never) });
    fs.writeFileSync(file, `${lines.join('\n')}\n`);
    expect(verifyAuditLog(file)).toMatchObject({ ok: false, problem: expect.stringContaining('line 3') });
  });

  it('marks a log without an end', () => {
    const audit = AuditLog.start(dir, { agent: 'cova-healer', mode: 'chat' }, { user: 'tester' });
    expect(verifyAuditLog(audit.file)).toMatchObject({ ok: true, ended: false });
  });
});

describe('maintenance session', () => {
  const maintain = { maintain: true };

  it('lets guard-rail changes through to the tester, but keeps secrets, the audit log and bypasses closed', () => {
    expect(checkToolCall(edit('.github/agents/cova-healer.agent.md'), root, maintain)).toEqual({
      allowed: true,
      guardRail: '.github/agents/cova-healer.agent.md',
    });
    expect(
      checkToolCall(shell('sed -i s/x/y/ projects/saucedemo/environments/local.ts'), root, maintain),
    ).toEqual({
      allowed: true,
      guardRail: 'projects/saucedemo/environments/local.ts',
    });
    expect(checkToolCall(edit('projects/saucedemo/spec/web/cart.spec.ts'), root, maintain)).toEqual({
      allowed: true,
    });
    for (const call of [
      edit('projects/protrader/.env.int'),
      edit('target/ai-audit/x.jsonl'),
      shell('rm -rf target/ai-audit'),
      shell('git commit --no-verify -m x'),
      shell('HUSKY=0 git push'),
      shell('npx playwright-cli click e1'),
      { ...edit(), content: [{ type: 'diff', path: path.resolve(root, '..', 'elsewhere.txt') }] },
    ]) {
      expect(checkToolCall(call, root, maintain).allowed).toBe(false);
    }
  });

  it('asks the tester for every guard-rail change, never auto-approves it, and logs it', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-maintain-'));
    try {
      const asked: PermissionRequest[] = [];
      const warnings: string[] = [];
      const audit = AuditLog.start(
        dir,
        { agent: 'cova-generator', mode: 'maintain', branch: 'chore/x' },
        { user: 't' },
      );
      const events = new GuardedEvents(
        {
          text: () => undefined,
          toolCall: () => undefined,
          toolCallUpdate: () => undefined,
          permission: async (request) => {
            asked.push(request);
            return 'once';
          },
          elicit: async () => ({ action: 'cancel' }),
          warn: (message) => warnings.push(message),
        },
        // even a rule that would match the command does not let a guard-rail change through
        { root: dir, autoApprove: [/^echo\s/], audit, maintain: true },
      );
      const options = [
        { optionId: 'once', name: 'Allow once', kind: 'allow_once' },
        { optionId: 'no', name: 'Deny', kind: 'reject_once' },
      ];
      const answer = await events.permission({
        sessionId: 's',
        toolCall: shell('echo rule >> .github/copilot-instructions.md'),
        options,
      });
      expect(answer).toBe('once');
      expect(asked).toHaveLength(1);
      expect(warnings[0]).toMatch(/^Maintenance: .*\.github\/copilot-instructions\.md/);
      const last = JSON.parse(fs.readFileSync(audit.file, 'utf8').trim().split('\n').at(-1)!) as Record<
        string,
        unknown
      >;
      expect(last).toMatchObject({
        event: 'permission',
        decidedBy: 'tester',
        outcome: 'allowed',
        guardRail: '.github/copilot-instructions.md',
        maintenance: true,
      });
      expect(await events.permission({ sessionId: 's', toolCall: edit('.env'), options })).toBe('no');
      expect(asked).toHaveLength(1);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('starts only at a terminal, on a working branch', () => {
    const on = (name: string | undefined) => () => name;
    expect(maintenanceBranch(root, { interactive: true, branch: on('chore/agent-rules') })).toBe(
      'chore/agent-rules',
    );
    expect(() => maintenanceBranch(root, { interactive: false, branch: on('chore/x') })).toThrow(
      /needs a terminal/,
    );
    expect(() => maintenanceBranch(root, { interactive: true, branch: on(undefined) })).toThrow(
      /git repository/,
    );
    for (const shared of ['main', 'master', 'develop', 'release/1.2', 'release-2026']) {
      expect(() => maintenanceBranch(root, { interactive: true, branch: on(shared) })).toThrow(
        new RegExp(`shared branch "${shared}"`),
      );
    }
    expect(() => maintenanceBranch(root, { interactive: true, branch: on('HEAD') })).toThrow(/detached HEAD/);
    expect(maintenancePrompt('chore/x')).toMatch(
      /maintenance session on branch "chore\/x"[\s\S]*Still never: \.env/,
    );
  });
});
