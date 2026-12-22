import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { branchSlug, commitMessage, ticketOf } from '../src/branches.js';
import { changedPaths, gitEnv } from '../src/git.js';
import { pullRequestUrl } from '../src/pullRequest.js';
import { SyncManager, type SyncStatus } from '../src/sync.js';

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

// Real git processes: on Windows one test runs dozens of git commands and takes several seconds, so 5 s is too short.
describe('SyncManager against a real repository', { timeout: 30_000 }, () => {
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
    // core.autocrlf=false: a global autocrlf=true (common on Windows) would check files out with CRLF.
    git(dir, 'clone', '-q', '-c', 'core.autocrlf=false', origin, target);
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

  it('stays off until the tester turns it on, and asks only until they answered', async () => {
    const { manager } = sync(tester);
    expect(await manager.sync()).toMatchObject({ state: 'off', decided: false });
    expect(git(tester, 'branch', '--show-current')).toBe('main');
    expect(await manager.setEnabled(false)).toMatchObject({ state: 'off', decided: true });
    expect(await manager.sync()).toMatchObject({ state: 'off', decided: true });
  });

  it('keeps main up to date when the tester has nothing of their own', async () => {
    write(colleague, 'packages/core/index.ts', 'export const x = 1;\n');
    git(colleague, 'commit', '-q', '-am', 'feat(core): x');
    git(colleague, 'push', '-q', 'origin', 'main');

    const status = await sync(tester).manager.setEnabled(true);

    expect(status).toMatchObject({ state: 'synced', branch: 'main', ahead: 0 });
    expect(git(tester, 'branch', '--show-current')).toBe('main');
    expect(git(tester, 'rev-parse', 'HEAD')).toBe(git(tester, 'rev-parse', 'origin/main'));
  });

  it('works on a ticket branch and goes back to main once it is merged on Bitbucket', async () => {
    const { manager } = sync(tester);
    await manager.setEnabled(true);
    write(tester, 'projects/demo/qa/features/f/plan.md', '# Plan\n');

    const started = await manager.startTicket('QA-123');

    expect(started).toMatchObject({ state: 'synced', branch: 'ticket/QA-123', ticket: 'QA-123', ahead: 1 });
    expect(git(tester, 'show', 'origin/ticket/QA-123:projects/demo/qa/features/f/plan.md')).toBe('# Plan');
    expect(started.prUrl).toBeUndefined(); // a local bare origin has no pull request page

    // the reviewer squash-merges the pull request and Bitbucket deletes the branch
    git(colleague, 'fetch', '-q', 'origin');
    git(colleague, 'merge', '-q', '--squash', 'origin/ticket/QA-123');
    git(colleague, 'commit', '-q', '-m', 'docs(qa): plan of QA-123');
    git(colleague, 'push', '-q', 'origin', 'main', ':ticket/QA-123');

    const merged = await manager.sync();

    expect(merged).toMatchObject({ state: 'synced', branch: 'main', ahead: 0 });
    expect(merged.ticket).toBeUndefined();
    expect(merged.message).toMatch(/QA-123 is merged/);
    expect(git(tester, 'branch', '--show-current')).toBe('main');
    expect(git(tester, 'branch', '--list', 'ticket/*')).toBe('');
    expect(git(tester, 'rev-parse', 'HEAD')).toBe(git(tester, 'rev-parse', 'origin/main'));
  });

  it('saves the work of one ticket before switching to the next, and resumes a ticket from Bitbucket', async () => {
    const { manager } = sync(tester);
    await manager.setEnabled(true);
    await manager.startTicket('QA-1');
    write(tester, 'projects/demo/qa/features/one/plan.md', '# One\n');

    const second = await manager.startTicket('QA-2');

    expect(second).toMatchObject({ state: 'synced', branch: 'ticket/QA-2' });
    expect(git(tester, 'show', 'origin/ticket/QA-1:projects/demo/qa/features/one/plan.md')).toBe('# One');
    expect(fs.existsSync(path.join(tester, 'projects/demo/qa/features/one/plan.md'))).toBe(false);

    // the same ticket on a second laptop
    const laptop = sync(colleague).manager;
    await laptop.setEnabled(true);
    expect(await laptop.startTicket('QA-1')).toMatchObject({ state: 'synced', branch: 'ticket/QA-1' });
    expect(fs.readFileSync(path.join(colleague, 'projects/demo/qa/features/one/plan.md'), 'utf8')).toBe(
      '# One\n',
    );
  });

  it('pauses when a ticket branch was deleted on Bitbucket without being merged', async () => {
    const { manager } = sync(tester);
    await manager.setEnabled(true);
    write(tester, 'projects/demo/qa/features/f/plan.md', '# Plan\n');
    await manager.startTicket('QA-7');
    git(colleague, 'push', '-q', 'origin', ':ticket/QA-7');

    const status = await manager.sync();

    expect(status.state).toBe('paused');
    expect(status.message).toMatch(/without being merged/);
    expect(git(tester, 'branch', '--show-current')).toBe('ticket/QA-7');
  });

  it('refuses a ticket switch with sync off or a key that is not a Jira key', async () => {
    const { manager } = sync(tester);
    await expect(manager.startTicket('QA-1')).rejects.toThrow(/Keep my work synced/);
    await expect(manager.startTicket('not a key')).rejects.toThrow(/Jira key/);
    expect(ticketOf('ticket/QA-1')).toBe('QA-1');
    expect(ticketOf('tester/jane')).toBeUndefined();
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
