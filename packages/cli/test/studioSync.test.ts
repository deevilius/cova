import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  branchSlug,
  gitEnv,
  changedPaths,
  commitMessage,
  pullRequestUrl,
  SyncManager,
  type SyncStatus,
} from '../src/server/sync.js';

// git hooks (e.g. pre-push in a worktree) export GIT_DIR and friends: without this, the git calls of the tests
// would work on the repository of the hook instead of the temporary ones
for (const variable of Object.keys(process.env).filter((name) => /^GIT_(?!CONFIG_NOSYSTEM)/.test(name))) {
  delete process.env[variable];
}

describe('sync helpers', () => {
  it('never lets git hook variables point sync at another repository', () => {
    const env = gitEnv({
      GIT_DIR: '/repo/.git',
      GIT_INDEX_FILE: 'i',
      GIT_WORK_TREE: '/repo',
      GIT_SSH: 'ssh',
      PATH: 'p',
    });
    expect(env).toEqual({ GIT_SSH: 'ssh', PATH: 'p' });
  });

  it('names the personal branch after the Git user', () => {
    expect(branchSlug('Jäne Doe')).toBe('jane-doe');
    expect(branchSlug('  Müller, Hans-Peter ')).toBe('muller-hans-peter');
    expect(branchSlug('???')).toBe('tester');
  });

  it('links the create-pull-request page of Bitbucket Cloud, Data Center and GitHub', () => {
    expect(pullRequestUrl('https://jane@bitbucket.org/team/cova.git', 'tester/jane', 'main')).toBe(
      'https://bitbucket.org/team/cova/pull-requests/new?source=tester%2Fjane&dest=main',
    );
    expect(pullRequestUrl('git@bitbucket.org:team/cova.git', 'tester/jane', 'main')).toBe(
      'https://bitbucket.org/team/cova/pull-requests/new?source=tester%2Fjane&dest=main',
    );
    expect(pullRequestUrl('https://git.bank.example/scm/qa/cova.git', 'tester/jane', 'main')).toBe(
      'https://git.bank.example/projects/QA/repos/cova/pull-requests?create&sourceBranch=refs%2Fheads%2Ftester%2Fjane&targetBranch=refs%2Fheads%2Fmain',
    );
    expect(pullRequestUrl('https://git.bank.example/bitbucket/scm/qa/cova.git', 'tester/jane', 'main')).toBe(
      'https://git.bank.example/bitbucket/projects/QA/repos/cova/pull-requests?create&sourceBranch=refs%2Fheads%2Ftester%2Fjane&targetBranch=refs%2Fheads%2Fmain',
    );
    expect(pullRequestUrl('ssh://git@git.bank.example:7999/qa/cova.git', 'tester/jane', 'main')).toMatch(
      /^https:\/\/git\.bank\.example\/projects\/QA\/repos\/cova\/pull-requests\?create/,
    );
    expect(pullRequestUrl('https://github.com/o/r.git', 'tester/jane', 'main')).toBe(
      'https://github.com/o/r/compare/main...tester%2Fjane?expand=1',
    );
    expect(pullRequestUrl('https://example.com/some/repo.git', 'b', 'main')).toBeUndefined();
    expect(pullRequestUrl('/local/bare.git', 'b', 'main')).toBeUndefined();
  });

  it('reads git status and writes a conventional commit message', () => {
    expect(
      changedPaths(' M projects/a/qa/x.md\0?? docs/y.md\0R  projects/a/new.md\0projects/a/old.md\0'),
    ).toEqual(['projects/a/qa/x.md', 'docs/y.md', 'projects/a/new.md']);
    expect(commitMessage(['projects/demo/qa/a.md'], 'after an edit in Studio')).toMatch(
      /^docs\(qa\): update demo \(1 file\)\n\nSynced by COVA Studio after an edit in Studio\.\n\n- projects\/demo\/qa\/a\.md\n$/,
    );
    expect(commitMessage(['projects/demo/qa/a.md', 'projects/demo/spec/b.spec.ts'])).toMatch(
      /^test\(demo\): update demo \(2 files\)/,
    );
  });
});

describe('SyncManager against a real repository', () => {
  let dir: string;
  let origin: string;
  let tester: string;
  let colleague: string;

  const git = (cwd: string, ...args: string[]) =>
    execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (cwd: string, file: string, content: string) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), content);
  };
  const clone = (name: string, user: string) => {
    const target = path.join(dir, name);
    git(dir, 'clone', '-q', origin, target);
    git(target, 'config', 'user.name', user);
    git(target, 'config', 'user.email', `${name}@example.invalid`);
    git(target, 'config', 'commit.gpgsign', 'false');
    git(target, 'config', 'core.hooksPath', '/dev/null-hooks');
    return target;
  };
  const sync = (cwd: string, isBusy = () => false) => {
    const events: SyncStatus[] = [];
    const manager = new SyncManager(cwd, (_type, data) => events.push(data as SyncStatus), { isBusy });
    return { manager, events };
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-sync-'));
    origin = path.join(dir, 'origin.git');
    git(dir, 'init', '-q', '--bare', '-b', 'main', origin);
    const seed = clone('seed', 'Seed');
    write(seed, 'projects/demo/qa/sessions/s/report.md', '# Report\n\nfirst\n');
    write(seed, 'packages/core/index.ts', 'export {};\n');
    git(seed, 'add', '-A');
    git(seed, 'commit', '-q', '-m', 'chore: start');
    git(seed, 'push', '-q', 'origin', 'main');
    tester = clone('tester', 'Jane Doe');
    colleague = clone('colleague', 'Max');
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  it('stays off until the tester turns it on', async () => {
    const { manager } = sync(tester);
    expect((await manager.sync()).state).toBe('off');
    expect(git(tester, 'branch', '--show-current')).toBe('main');
  });

  it('moves the tester to their branch, commits projects/ only, brings in main and pushes', async () => {
    write(tester, 'projects/demo/qa/sessions/s/report.md', '# Report\n\nfirst\nmine\n');
    write(tester, 'projects/demo/qa/features/f/plan.md', '# Plan\n');
    write(tester, 'notes.txt', 'private\n');
    write(colleague, 'packages/core/index.ts', 'export const x = 1;\n');
    git(colleague, 'commit', '-q', '-am', 'feat(core): x');
    git(colleague, 'push', '-q', 'origin', 'main');

    const { manager, events } = sync(tester);
    const status = await manager.setEnabled(true);

    expect(status).toMatchObject({ enabled: true, state: 'synced', branch: 'tester/jane-doe', base: 'main' });
    expect(status.outside).toEqual(['notes.txt']);
    expect(status.ahead).toBe(2);
    expect(events.some((event) => event.state === 'syncing')).toBe(true);
    expect(git(tester, 'branch', '--show-current')).toBe('tester/jane-doe');
    expect(git(tester, 'log', '-1', '--format=%s', 'origin/tester/jane-doe')).toMatch(/^Merge /);
    expect(git(tester, 'show', 'origin/tester/jane-doe:packages/core/index.ts')).toContain('x = 1');
    expect(git(tester, 'show', 'origin/tester/jane-doe:projects/demo/qa/features/f/plan.md')).toBe('# Plan');
    expect(git(tester, 'status', '--porcelain')).toBe('?? notes.txt');
    expect(git(tester, 'log', '--format=%s', '--no-merges', '-1')).toBe('docs(qa): update demo (2 files)');
  });

  it('pauses on a conflict, keeps the tester’s work and never resolves it', async () => {
    const { manager } = sync(tester);
    await manager.setEnabled(true);
    write(colleague, 'projects/demo/qa/sessions/s/report.md', '# Report\n\ntheirs\n');
    git(colleague, 'commit', '-q', '-am', 'docs(qa): theirs');
    git(colleague, 'push', '-q', 'origin', 'main');
    write(tester, 'projects/demo/qa/sessions/s/report.md', '# Report\n\nmine\n');

    const status = await manager.sync('after an edit');

    expect(status.state).toBe('paused');
    expect(status.conflicts).toEqual(['projects/demo/qa/sessions/s/report.md']);
    expect(fs.readFileSync(path.join(tester, 'projects/demo/qa/sessions/s/report.md'), 'utf8')).toContain(
      'mine',
    );
    expect(fs.existsSync(path.join(tester, '.git', 'MERGE_HEAD'))).toBe(false);
    expect(git(tester, 'status', '--porcelain')).toBe('');
    const report = await manager.report();
    expect(report).toContain('Conflicting files:');
    expect(report).toContain('tester/jane-doe');
  });

  it('waits while an agent works', async () => {
    git(tester, 'config', 'cova.sync', 'true');
    write(tester, 'projects/demo/qa/sessions/s/report.md', 'half written');
    const { manager } = sync(tester, () => true);
    const status = await manager.sync();
    manager.dispose();
    expect(status.state).toBe('pending');
    expect(git(tester, 'rev-list', '--count', 'HEAD')).toBe('1');
  });

  it('stays out of the way on a developer branch and reports a missing remote as an error', async () => {
    git(tester, 'config', 'cova.sync', 'true');
    git(tester, 'switch', '-q', '-c', 'feature/x');
    expect((await sync(tester).manager.sync()).state).toBe('paused');

    git(colleague, 'config', 'cova.sync', 'true');
    git(colleague, 'remote', 'remove', 'origin');
    const status = await sync(colleague).manager.sync();
    expect(['error', 'offline']).toContain(status.state);
    expect(status.message).toBeTruthy();
  });
});
