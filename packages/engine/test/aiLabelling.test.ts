import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PENDING_FILE, recordAiChanges } from '../src/acp/audit.js';
import { aiCommits, formatAiCommits, gitIn, runAiCommits } from '../src/commands/aiCommits.js';
import { aiHarnessChecks } from '../src/commands/doctor.js';

// git hooks (e.g. pre-push in a worktree) export GIT_DIR and friends: without this, the git calls of the tests
// and of the code under test would work on the repository of the hook instead of the temporary one
for (const variable of Object.keys(process.env).filter((name) => /^GIT_(?!CONFIG_NOSYSTEM)/.test(name))) {
  delete process.env[variable];
}

const TRAILER_SCRIPT = path.resolve(__dirname, '../../../scripts/ai-trailer.mjs');

let repo: string;
const git = (...args: string[]) => {
  const result = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')}: ${result.stderr}`);
  }
  return result.stdout;
};
const write = (file: string, text = 'x') => {
  fs.mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
  fs.writeFileSync(path.join(repo, file), text);
};
/** A commit as git and the hooks of the repository make it: prepare-commit-msg, commit, post-commit. */
const commit = (subject: string, ...files: string[]) => {
  for (const file of files) {
    write(file, `${subject} ${file}`);
  }
  git('add', ...files);
  const message = path.join(repo, '.git', 'COMMIT_EDITMSG');
  fs.writeFileSync(message, `${subject}\n`);
  hook('prepare-commit-msg', message, 'message');
  git('commit', '-q', '-F', message);
  hook('post-commit');
};
const hook = (...args: string[]) => {
  const result = spawnSync(process.execPath, [TRAILER_SCRIPT, ...args], { cwd: repo, encoding: 'utf8' });
  expect(result.stderr).toBe('');
  return result.stdout;
};
const pending = () =>
  fs.existsSync(path.join(repo, PENDING_FILE))
    ? (
        JSON.parse(fs.readFileSync(path.join(repo, PENDING_FILE), 'utf8')) as {
          files: Record<string, string[]>;
        }
      ).files
    : undefined;

beforeEach(() => {
  repo = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-ai-label-'));
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Tester');
  git('config', 'user.email', 'tester@example.invalid');
  git('config', 'commit.gpgsign', 'false');
  commit('chore: start', 'README.md');
  git('switch', '-q', '-c', 'feature/x');
});
afterEach(() => fs.rmSync(repo, { recursive: true, force: true }));

describe('AI-Assisted trailer (scripts/ai-trailer.mjs)', () => {
  it('marks a commit with files of a cova ai session and forgets them after the commit', () => {
    recordAiChanges(repo, 'cova-healer', ['spec/cart.spec.ts', 'src/Cart.ts']);
    recordAiChanges(repo, 'cova-writer', ['src/Cart.ts']);
    expect(pending()).toEqual({
      'spec/cart.spec.ts': ['cova-healer'],
      'src/Cart.ts': ['cova-healer', 'cova-writer'],
    });

    commit('fix: heal the cart test', 'spec/cart.spec.ts');
    expect(git('log', '-1', '--format=%B')).toMatch(/fix: heal the cart test\n\nAI-Assisted: cova-healer\n/);
    expect(pending()).toEqual({ 'src/Cart.ts': ['cova-healer', 'cova-writer'] });

    commit('fix: cart element', 'src/Cart.ts');
    expect(git('log', '-1', '--format=%(trailers:key=AI-Assisted,valueonly,separator=%x2C)').trim()).toBe(
      'cova-healer,cova-writer',
    );
    expect(pending()).toBeUndefined();
  });

  it('leaves commits without AI changes alone and does not add a trailer twice', () => {
    commit('docs: by hand', 'docs.md');
    expect(git('log', '-1', '--format=%B').trim()).toBe('docs: by hand');

    recordAiChanges(repo, 'cova-healer', ['a.ts']);
    write('a.ts');
    git('add', 'a.ts');
    const message = path.join(repo, '.git', 'COMMIT_EDITMSG');
    fs.writeFileSync(message, 'fix: a\n\nAI-Assisted: cova-healer\n');
    hook('prepare-commit-msg', message, 'message');
    expect(fs.readFileSync(message, 'utf8').match(/AI-Assisted/g)).toHaveLength(1);
  });

  it('never blocks a commit, also with a broken list', () => {
    fs.mkdirSync(path.join(repo, 'target', 'ai-audit'), { recursive: true });
    fs.writeFileSync(path.join(repo, PENDING_FILE), '{ not json');
    commit('fix: b', 'b.ts');
    expect(git('log', '-1', '--format=%s').trim()).toBe('fix: b');
  });
});

describe('cova ai commits', () => {
  it('lists the AI-assisted commits of the branch and flags guard-rail files', () => {
    commit('test: by hand', 'spec/manual.spec.ts');
    recordAiChanges(repo, 'cova-healer', ['spec/cart.spec.ts']);
    commit('fix: heal', 'spec/cart.spec.ts');
    recordAiChanges(repo, 'cova-writer', ['.vscode/settings.json', 'spec/new.spec.ts']);
    commit('test: new', '.vscode/settings.json', 'spec/new.spec.ts');

    const commits = aiCommits(gitIn(repo), 'main');
    expect(
      commits.map(({ subject, agents, files, guardRailFiles }) => ({
        subject,
        agents,
        files,
        guardRailFiles,
      })),
    ).toEqual([
      { subject: 'fix: heal', agents: ['cova-healer'], files: ['spec/cart.spec.ts'], guardRailFiles: [] },
      {
        subject: 'test: new',
        agents: ['cova-writer'],
        files: ['.vscode/settings.json', 'spec/new.spec.ts'],
        guardRailFiles: ['.vscode/settings.json'],
      },
    ]);
    const report = formatAiCommits(commits, 'main');
    expect(report).toContain('## AI-assisted commits since main: 2');
    expect(report).toContain('  - .vscode/settings.json ⚠ guard-rail file');
    expect(report).toMatch(/1 commit\(s\) change guard-rail files/);

    expect(runAiCommits(repo, 'main', { print: () => undefined })).toBe(0);
    expect(runAiCommits(repo, 'main', { strict: true, print: () => undefined })).toBe(1);
  });

  it('says so when there are none', () => {
    commit('test: by hand', 'spec/manual.spec.ts');
    const lines: string[] = [];
    expect(runAiCommits(repo, undefined, { strict: true, print: (line) => lines.push(line) })).toBe(0);
    expect(lines).toEqual(['No AI-assisted commits since main.']);
  });
});

describe('cova doctor: AI harness', () => {
  const settings = (rules: string[]) =>
    write(
      '.vscode/settings.json',
      JSON.stringify({
        'chat.tools.terminal.autoApprove': Object.fromEntries(rules.map((rule) => [rule, true])),
      }),
    );
  const hooks = () => {
    write('.husky/prepare-commit-msg');
    write('.husky/post-commit');
  };

  it('is fine with the repository set-up', () => {
    settings([
      '/^npx (--no-install )?cova browser(?!.*\\s--confirmed(\\s|$))\\s/',
      '/^npx cova (env|list)\\b/',
    ]);
    hooks();
    expect(aiHarnessChecks(repo, () => '.husky/_').map((check) => check.status)).toEqual(['ok', 'ok']);
  });

  it('fails when auto-approve lets the browser run past cova browser or a confirmation', () => {
    settings(['/^npx playwright-cli\\s/', '/^npx cova browser\\s/']);
    hooks();
    const [approve] = aiHarnessChecks(repo, () => '.husky/_');
    expect(approve).toMatchObject({
      status: 'fail',
      message: expect.stringContaining('npx playwright-cli snapshot'),
    });
    expect(approve!.message).toContain('--confirmed');
  });

  it('warns when the git hooks are not active and fails when they are missing', () => {
    settings([]);
    hooks();
    expect(aiHarnessChecks(repo, () => undefined)[1]).toMatchObject({ status: 'warn' });
    fs.rmSync(path.join(repo, '.husky'), { recursive: true });
    expect(aiHarnessChecks(repo, () => '.husky/_')[1]).toMatchObject({
      status: 'fail',
      message: 'git hooks missing: prepare-commit-msg, post-commit',
    });
  });
});
