import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { selfUpdate } from '../bin/self-update.js';

// git hooks (e.g. pre-push) export GIT_DIR and friends: without this, git would work on the hook's repository
for (const variable of Object.keys(process.env).filter((name) => /^GIT_(?!CONFIG_NOSYSTEM)/.test(name))) {
  delete process.env[variable];
}

describe('selfUpdate against a real repository', () => {
  let dir: string;
  let origin: string;
  let tester: string;
  let colleague: string;
  let logs: string[];

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (cwd: string, file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), content);
  };
  const clone = (name: string) => {
    const target = path.join(dir, name);
    git(dir, 'clone', '-q', origin, target);
    git(target, 'config', 'user.name', name);
    git(target, 'config', 'user.email', `${name}@example.invalid`);
    git(target, 'config', 'commit.gpgsign', 'false');
    git(target, 'config', 'core.hooksPath', '/dev/null-hooks');
    return target;
  };
  const pushFromColleague = (file: string, content: string) => {
    write(colleague, file, content);
    git(colleague, 'add', '-A');
    git(colleague, 'commit', '-q', '-m', `chore: ${file}`);
    git(colleague, 'push', '-q', 'origin', 'main');
  };
  const installs: string[] = [];
  const update = (cwd: string, options: Parameters<typeof selfUpdate>[1] = {}) =>
    selfUpdate(path.join(cwd, 'packages', 'cli'), {
      env: {},
      isTTY: true,
      log: (message) => logs.push(message),
      install: (root) => {
        installs.push(root);
        return 0;
      },
      ...options,
    });

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-update-'));
    origin = path.join(dir, 'origin.git');
    logs = [];
    installs.length = 0;
    git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
    const seed = clone('seed');
    write(seed, 'packages/cli/src/cli.ts', 'export {};\n');
    write(seed, 'package-lock.json', '{}\n');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-q', '-m', 'chore: start');
    git(seed, 'push', '-q', 'origin', 'main');
    tester = clone('tester');
    colleague = clone('colleague');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('fast-forwards main and keeps an uncommitted change in another file', () => {
    pushFromColleague('packages/cli/src/cli.ts', 'export const x = 1;\n');
    write(tester, 'projects/demo/notes.md', 'mine\n');

    expect(update(tester)).toBe('updated');
    expect(git(tester, 'rev-parse', 'HEAD')).toBe(git(tester, 'rev-parse', 'origin/main'));
    expect(fs.readFileSync(path.join(tester, 'projects/demo/notes.md'), 'utf8')).toBe('mine\n');
    expect(logs.join('\n')).toMatch(/updated to the latest main \(1 new commit\)/);
    expect(installs).toEqual([]);
  });

  it('runs npm install when the lock file changed', () => {
    pushFromColleague('package-lock.json', '{ "new": true }\n');
    expect(update(tester)).toBe('updated');
    expect(installs).toHaveLength(1);
  });

  it('checks at most once an hour', () => {
    expect(update(tester, { now: 1_000_000 })).toBe('up-to-date');
    pushFromColleague('packages/cli/src/cli.ts', 'export const x = 1;\n');
    expect(update(tester, { now: 1_000_000 + 60_000 })).toBe('skipped');
    expect(update(tester, { now: Date.now() + 2 * 60 * 60_000 })).toBe('updated');
  });

  it('only reports on another branch and with local commits on main', () => {
    pushFromColleague('packages/cli/src/cli.ts', 'export const x = 1;\n');
    git(tester, 'switch', '-q', '-c', 'feature/x');
    expect(update(tester)).toBe('behind');
    expect(logs.pop()).toMatch(/your branch feature\/x does not have yet/);

    git(tester, 'switch', '-q', 'main');
    write(tester, 'projects/demo/a.md', 'a\n');
    git(tester, 'add', '-A');
    git(tester, 'commit', '-q', '-m', 'docs: a');
    expect(update(tester, { intervalMs: 0 })).toBe('behind');
    expect(logs.pop()).toMatch(/1 of its own – not updated/);
  });

  it('never overwrites an uncommitted change in a file that changed upstream', () => {
    pushFromColleague('packages/cli/src/cli.ts', 'export const x = 1;\n');
    write(tester, 'packages/cli/src/cli.ts', 'export const mine = 1;\n');
    expect(update(tester)).toBe('failed');
    expect(fs.readFileSync(path.join(tester, 'packages/cli/src/cli.ts'), 'utf8')).toBe(
      'export const mine = 1;\n',
    );
  });

  it('stays out of CI, scripts, offline clones and clones that opted out', () => {
    pushFromColleague('packages/cli/src/cli.ts', 'export const x = 1;\n');
    expect(update(tester, { env: { JENKINS_URL: 'https://jenkins' } })).toBe('skipped');
    expect(update(tester, { env: { COVA_SKIP_UPDATE: '1' } })).toBe('skipped');
    expect(update(tester, { isTTY: false })).toBe('skipped');
    git(tester, 'config', 'cova.autoUpdate', 'false');
    expect(update(tester)).toBe('skipped');
    git(tester, 'config', '--unset', 'cova.autoUpdate');
    git(tester, 'remote', 'set-url', 'origin', path.join(dir, 'missing.git'));
    expect(update(tester)).toBe('skipped');
    expect(git(tester, 'rev-list', '--count', 'HEAD')).toBe('1');
  });
});
