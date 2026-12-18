import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { redactUrlCredentials } from '../commands/setup.js';

/**
 * Keeps a tester's work in Git without Git: Studio commits the changes in `projects/` to a personal branch
 * `tester/<name>`, merges the latest `main` into it and pushes it – on start, every few minutes, after a chat and
 * after a save in the editor. A conflict is never resolved automatically: the merge is aborted, nothing is lost and
 * Studio asks the tester to get help. Opt-in per clone (`git config cova.sync true`); developers keep their own Git.
 * Decision: docs/decisions/0006-tester-sync.md.
 */

/** Where sync stands, as the badge in the header shows it. */
export type SyncState = 'off' | 'synced' | 'pending' | 'syncing' | 'paused' | 'offline' | 'error';

export interface SyncStatus {
  enabled: boolean;
  state: SyncState;
  /** The personal branch, e.g. `tester/jane-doe`. */
  branch?: string;
  /** The branch everybody shares, usually `main`. */
  base: string;
  /** Files changed on the branch compared with `main` – what "Share for review" would show. */
  ahead: number;
  /** Changed files in `projects/` that are not synced yet. */
  pending: number;
  /** Changed files outside `projects/` – sync never commits them. */
  outside: string[];
  /** Files both the tester and somebody else changed (state `paused`). */
  conflicts: string[];
  /** Plain-language explanation of `paused`, `offline` and `error`. */
  message?: string;
  /** When the last sync went through (ms epoch). */
  lastSync?: number;
  /** Bitbucket (or GitHub) page that creates the pull request of the branch. */
  prUrl?: string;
}

/** Runs git in a folder; never throws – `code` tells. */
export type Git = (args: string[], options?: { timeout?: number }) => Promise<GitResult>;

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

/**
 * The environment for git without the variables that point it at another repository (git hooks export them) –
 * sync works on `cwd` and nothing else.
 */
export function gitEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const clean = { ...env };
  for (const name of [
    'GIT_DIR',
    'GIT_WORK_TREE',
    'GIT_INDEX_FILE',
    'GIT_COMMON_DIR',
    'GIT_OBJECT_DIRECTORY',
    'GIT_PREFIX',
  ]) {
    delete clean[name];
  }
  return clean;
}

/** Git through `execFile` (no shell), with a timeout so a hanging network or hook can't block sync forever. */
export function gitIn(cwd: string): Git {
  return (args, { timeout = 60_000 } = {}) =>
    new Promise((resolve) => {
      execFile(
        'git',
        args,
        { cwd, env: gitEnv(), timeout, windowsHide: true, maxBuffer: 16 * 1024 * 1024, encoding: 'utf8' },
        (error, stdout, stderr) => {
          const code = error ? (typeof error.code === 'number' ? error.code : 1) : 0;
          resolve({ code, stdout, stderr: stderr || (error && !stdout ? error.message : '') });
        },
      );
    });
}

/** `Jäne Doe` → `jane-doe`: the name part of the personal branch. */
export function branchSlug(name: string): string {
  return (
    name
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'tester'
  );
}

/**
 * The page that opens a pull request from `branch` into `base`: Bitbucket Cloud, Bitbucket Data Center (the
 * `/scm/` clone URLs and SSH on port 7999) and GitHub. `undefined` for a host it doesn't know.
 */
export function pullRequestUrl(remote: string, branch: string, base: string): string | undefined {
  const parsed = parseRemote(remote);
  if (!parsed) {
    return undefined;
  }
  const { host, segments } = parsed;
  const [owner, repo] = segments.slice(-2);
  if (!owner || !repo) {
    return undefined;
  }
  if (host === 'bitbucket.org') {
    return `https://bitbucket.org/${owner}/${repo}/pull-requests/new?${new URLSearchParams({ source: branch, dest: base })}`;
  }
  if (host === 'github.com') {
    return `https://github.com/${owner}/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(branch)}?expand=1`;
  }
  // Bitbucket Data Center: https://host[/context]/scm/PROJ/repo.git or ssh://git@host:7999/proj/repo.git
  const scm = segments.indexOf('scm');
  const context = scm > 0 ? `/${segments.slice(0, scm).join('/')}` : '';
  if (scm >= 0 || parsed.ssh) {
    const query = `create&sourceBranch=${encodeURIComponent(`refs/heads/${branch}`)}&targetBranch=${encodeURIComponent(`refs/heads/${base}`)}`;
    return `https://${host}${context}/projects/${encodeURIComponent(owner.toUpperCase())}/repos/${encodeURIComponent(repo)}/pull-requests?${query}`;
  }
  return undefined;
}

function parseRemote(remote: string): { host: string; segments: string[]; ssh: boolean } | undefined {
  const trimmed = remote.trim().replace(/\.git$/, '');
  // scp-like: git@bitbucket.org:team/repo
  const scp = /^(?:[^@/]+@)?([^:/]+):(?!\/)(.+)$/.exec(trimmed);
  if (scp && !/^[a-z]+:\/\//i.test(trimmed)) {
    return { host: scp[1]!.toLowerCase(), segments: scp[2]!.split('/').filter(Boolean), ssh: true };
  }
  try {
    const url = new URL(trimmed);
    return {
      host: url.hostname.toLowerCase(),
      segments: url.pathname.split('/').filter(Boolean).map(decodeURIComponent),
      ssh: url.protocol === 'ssh:',
    };
  } catch {
    return undefined;
  }
}

/** The paths of `git status --porcelain -z` (for a rename: the new path). */
export function changedPaths(porcelain: string): string[] {
  const entries = porcelain.split('\0');
  const paths: string[] = [];
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    if (entry.length < 4) {
      continue;
    }
    paths.push(entry.slice(3));
    if (entry[0] === 'R' || entry[0] === 'C') {
      i++; // the old path follows
    }
  }
  return paths;
}

/** Conventional commit message of a sync: `docs(qa): …` for test artefacts, `test(<project>): …` otherwise. */
export function commitMessage(files: string[], reason?: string): string {
  const projects = [...new Set(files.map((file) => file.split('/')[1]).filter(Boolean))];
  const artefactsOnly = files.every((file) => /^projects\/[^/]+\/qa\//.test(file));
  const scope = artefactsOnly
    ? 'qa'
    : projects.length === 1
      ? projects[0]!.replace(/[^\w./,-]/g, '-')
      : 'tests';
  const subject = `${artefactsOnly ? 'docs' : 'test'}(${scope}): update ${projects.join(', ') || 'projects'} (${files.length} ${files.length === 1 ? 'file' : 'files'})`;
  const body = [
    ...(reason ? [`Synced by COVA Studio ${reason}.`, ''] : []),
    ...files.map((file) => `- ${file}`),
  ];
  return `${subject}\n\n${body.join('\n')}\n`;
}

const NETWORK =
  /could not resolve host|unable to access|connection (timed out|refused)|network is unreachable|could not read from remote|timed out/i;
const AUTH = /authentication failed|permission denied|403|401|invalid credentials|could not read username/i;

/** One line that explains a failed git command to a tester. */
function explain(result: GitResult, what: string): { state: SyncState; message: string } {
  const output = `${result.stderr}\n${result.stdout}`;
  if (AUTH.test(output)) {
    return {
      state: 'error',
      message: `Bitbucket did not accept your sign-in while trying to ${what}. Sign in to Git again (or ask a developer).`,
    };
  }
  if (NETWORK.test(output)) {
    return {
      state: 'offline',
      message: `Bitbucket is not reachable – your work is saved locally and syncs later.`,
    };
  }
  const last = output
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' · ');
  return { state: 'error', message: `Could not ${what}: ${last || 'git failed'}` };
}

export interface SyncOptions {
  /** Whether an agent is at work – sync waits, so it never commits half-written files. */
  isBusy?: () => boolean;
  git?: Git;
  /** How often sync runs on its own; default 5 min. */
  intervalMs?: number;
  now?: () => number;
}

/** Sync of one clone; `publish` sends every new status as a `sync` event to the open pages. */
export class SyncManager {
  private readonly git: Git;
  private readonly now: () => number;
  private current: SyncStatus = {
    enabled: false,
    state: 'off',
    base: 'main',
    ahead: 0,
    pending: 0,
    outside: [],
    conflicts: [],
  };
  private running: Promise<SyncStatus> | undefined;
  private again = false;
  private interval: NodeJS.Timeout | undefined;
  private timer: NodeJS.Timeout | undefined;
  private reason: string | undefined;

  constructor(
    root: string,
    private readonly publish: (type: string, data: unknown) => void = () => {},
    private readonly options: SyncOptions = {},
  ) {
    this.git = options.git ?? gitIn(root);
    this.now = options.now ?? Date.now;
  }

  status(): SyncStatus {
    return this.current;
  }

  /** Syncs now and then every `intervalMs`. */
  start(): void {
    this.request('when Studio started');
    this.interval = setInterval(() => this.request(), this.options.intervalMs ?? 5 * 60_000);
    this.interval.unref();
  }

  /** Asks for a sync in `delayMs` (a later request moves it); `reason` goes into the commit message. */
  request(reason?: string, delayMs = 0): void {
    this.reason = reason ?? this.reason;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync().catch(() => {}), delayMs);
    this.timer.unref();
  }

  /** A file was saved: show "not synced yet" at once, sync after `delayMs` of quiet. */
  changed(reason: string, delayMs: number): void {
    if (this.current.enabled && (this.current.state === 'synced' || this.current.state === 'pending')) {
      this.set({ state: 'pending', pending: Math.max(1, this.current.pending) });
    }
    this.request(reason, delayMs);
  }

  /** Turns sync on or off for this clone (`git config cova.sync`). */
  async setEnabled(enabled: boolean): Promise<SyncStatus> {
    await this.git(['config', '--local', 'cova.sync', String(enabled)]);
    if (enabled) {
      return this.sync('when sync was turned on');
    }
    return this.set({ enabled: false, state: 'off', message: undefined });
  }

  /** Runs one sync; a sync asked for while one runs follows right after it. */
  sync(reason?: string): Promise<SyncStatus> {
    if (reason) {
      this.reason = reason;
    }
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run()
      .catch((error: unknown) => this.set({ state: 'error', message: (error as Error).message }))
      .finally(() => {
        this.running = undefined;
        if (this.again) {
          this.again = false;
          this.request();
        }
      });
    return this.running;
  }

  /** What a developer needs to help: branch, state, conflicts, `git status`, the last commits. */
  async report(): Promise<string> {
    const status = this.current;
    const [gitStatus, log, remote] = await Promise.all([
      this.git(['status', '--short', '--branch']),
      this.git(['log', '--oneline', '--graph', '-15', '--all', '--decorate']),
      this.git(['remote', 'get-url', 'origin']),
    ]);
    return [
      'COVA Studio – sync report',
      `Time: ${new Date(this.now()).toISOString()}`,
      `Remote: ${redactUrlCredentials(remote.stdout.trim()) || '(none)'}`,
      `Branch: ${status.branch ?? '(unknown)'} → ${status.base}`,
      `State: ${status.state}${status.message ? ` – ${status.message}` : ''}`,
      ...(status.conflicts.length
        ? ['Conflicting files:', ...status.conflicts.map((file) => `  ${file}`)]
        : []),
      ...(status.outside.length
        ? ['Changed outside projects/ (not synced):', ...status.outside.map((file) => `  ${file}`)]
        : []),
      '',
      'git status:',
      gitStatus.stdout.trimEnd(),
      '',
      'git log:',
      log.stdout.trimEnd(),
      '',
    ].join('\n');
  }

  dispose(): void {
    clearInterval(this.interval);
    clearTimeout(this.timer);
  }

  private set(patch: Partial<SyncStatus>): SyncStatus {
    this.current = { ...this.current, ...patch };
    this.publish('sync', this.current);
    return this.current;
  }

  private async run(): Promise<SyncStatus> {
    const git = this.git;
    const enabled = (await git(['config', '--get', 'cova.sync'])).stdout.trim() === 'true';
    if (!enabled) {
      return this.set({ enabled: false, state: 'off', message: undefined });
    }
    const base = await this.baseBranch();
    this.set({ enabled: true, base });

    const gitDir = (await git(['rev-parse', '--absolute-git-dir'])).stdout.trim();
    if (
      gitDir &&
      ['MERGE_HEAD', 'rebase-merge', 'rebase-apply'].some((f) => fs.existsSync(path.join(gitDir, f)))
    ) {
      return this.set({
        state: 'paused',
        message: 'Git is in the middle of a merge. Ask a developer to finish it – sync waits until then.',
      });
    }

    const branch = await this.personalBranch(base);
    if (typeof branch !== 'string') {
      return this.set(branch);
    }
    const changes = await this.localChanges();
    if (this.options.isBusy?.()) {
      this.request(undefined, 60_000);
      return this.set({
        branch,
        pending: changes.projects.length,
        outside: changes.outside,
        ...(changes.projects.length ? { state: 'pending', message: 'Waits until the agent is done.' } : {}),
      });
    }
    this.set({ branch, state: 'syncing', pending: changes.projects.length, outside: changes.outside });

    if (changes.projects.length) {
      await git(['add', '-A', '--', 'projects']);
      const commit = await git(
        ['commit', '-m', commitMessage(changes.projects, this.reason), '--', 'projects'],
        {
          timeout: 180_000,
        },
      );
      if (commit.code !== 0) {
        return this.set({
          state: 'error',
          message: `Could not save your changes in Git: ${lastLines(commit)}`,
        });
      }
      this.reason = undefined;
    }

    const fetch = await git(['fetch', '--prune', 'origin'], { timeout: 120_000 });
    if (fetch.code !== 0) {
      return this.set({ ...explain(fetch, 'download the latest changes'), pending: 0 });
    }
    for (const upstream of [`origin/${branch}`, `origin/${base}`]) {
      if ((await git(['rev-parse', '--verify', '-q', upstream])).code !== 0) {
        continue;
      }
      const merge = await git(['merge', '--no-edit', upstream], { timeout: 120_000 });
      if (merge.code !== 0) {
        const conflicts = (await git(['diff', '--name-only', '--diff-filter=U'])).stdout
          .split('\n')
          .filter(Boolean);
        await git(['merge', '--abort']);
        return this.set({
          state: 'paused',
          pending: 0,
          conflicts,
          message: conflicts.length
            ? 'You and a colleague changed the same file. Your work is safe – ask a developer to merge it.'
            : `The latest changes could not be merged: ${lastLines(merge)}`,
        });
      }
    }

    const push = await git(['push', '-u', 'origin', `HEAD:refs/heads/${branch}`], { timeout: 600_000 });
    if (push.code !== 0) {
      return this.set({ ...explain(push, 'upload your work'), pending: 0 });
    }

    const ahead = (await git(['diff', '--name-only', `origin/${base}...HEAD`])).stdout
      .split('\n')
      .filter(Boolean);
    const remote = (await git(['remote', 'get-url', 'origin'])).stdout.trim();
    return this.set({
      state: 'synced',
      pending: 0,
      conflicts: [],
      message: undefined,
      lastSync: this.now(),
      ahead: ahead.length,
      prUrl: ahead.length ? pullRequestUrl(remote, branch, base) : undefined,
    });
  }

  /** `main`, or whatever `origin/HEAD` names. */
  private async baseBranch(): Promise<string> {
    const head = (
      await this.git(['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD'])
    ).stdout.trim();
    return head.startsWith('origin/') ? head.slice('origin/'.length) : 'main';
  }

  /**
   * The tester's branch, created on the first sync from where they are – keeps every local commit and every
   * uncommitted change. On another branch than `main` or `tester/…` sync stays out of the way.
   */
  private async personalBranch(base: string): Promise<string | Partial<SyncStatus>> {
    const current = (await this.git(['symbolic-ref', '--short', '-q', 'HEAD'])).stdout.trim();
    if (current.startsWith('tester/')) {
      return current;
    }
    if (current !== base) {
      return {
        state: 'paused',
        message: current
          ? `You are on branch "${current}". Sync only works on ${base} or your tester/ branch.`
          : 'Git is not on a branch. Ask a developer.',
      };
    }
    const name = (await this.git(['config', 'user.name'])).stdout.trim() || os.userInfo().username;
    const branch = `tester/${branchSlug(name)}`;
    const exists = (await this.git(['rev-parse', '--verify', '-q', `refs/heads/${branch}`])).code === 0;
    const switched = await this.git(exists ? ['switch', branch] : ['switch', '-c', branch]);
    if (switched.code !== 0) {
      return {
        state: 'paused',
        message: `Could not switch to your branch ${branch}: ${lastLines(switched)}`,
      };
    }
    return branch;
  }

  private async localChanges(): Promise<{ projects: string[]; outside: string[] }> {
    const status = await this.git(['status', '--porcelain=v1', '-z', '--untracked-files=all']);
    const paths = changedPaths(status.stdout);
    return {
      projects: paths.filter((file) => file.startsWith('projects/')),
      outside: paths.filter((file) => !file.startsWith('projects/')),
    };
  }
}

function lastLines(result: GitResult): string {
  return `${result.stderr}\n${result.stdout}`
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' · ');
}
