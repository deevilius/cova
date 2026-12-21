import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { redactUrlCredentials } from '@comdirect-qa/cova-engine/commands/setup.js';

/**
 * Keeps a tester's work in Git without Git. On `main` without own changes Studio just keeps `main` up to date. Work
 * on a Jira ticket happens on a short-lived branch `ticket/<KEY>` that Studio starts from the ticket workspace (work
 * that belongs to no ticket goes to the fallback branch `tester/<name>`): Studio commits the changes in `projects/`,
 * merges the latest `main` into the branch and pushes it – on start, every few minutes, after a chat and after a save
 * in the editor. Once the branch is merged and deleted on Bitbucket, Studio switches back to `main` and removes it.
 * A conflict is never resolved automatically: the merge is aborted, nothing is lost and Studio asks the tester to get
 * help. Opt-in per clone (`git config cova.sync true`); developers keep their own Git.
 * Decisions: docs/decisions/0006-tester-sync.md, docs/decisions/0007-branching.md.
 */

/** Where sync stands, as the badge in the header shows it. */
export type SyncState = 'off' | 'synced' | 'pending' | 'syncing' | 'paused' | 'offline' | 'error';

export interface SyncStatus {
  enabled: boolean;
  /** Whether `cova.sync` was ever set in this clone – Studio asks once until it is. */
  decided: boolean;
  state: SyncState;
  /** The branch sync works on: `main`, `ticket/QA-123` or the fallback `tester/jane-doe`. */
  branch?: string;
  /** The Jira key of a `ticket/` branch. */
  ticket?: string;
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

/** A Jira key as Studio's ticket workspace knows it, e.g. `QA-123`. */
const TICKET_KEY = /^[A-Z][A-Z0-9_]{0,19}-\d{1,9}$/;

/** `ticket/QA-123` → `QA-123`; undefined for any other branch. */
export function ticketOf(branch: string | undefined): string | undefined {
  return branch?.startsWith('ticket/') ? branch.slice('ticket/'.length) : undefined;
}

/** Whether sync may work on `branch`: the tester's ticket branches and the personal fallback branch. */
function isWorkBranch(branch: string): boolean {
  return branch.startsWith('ticket/') || branch.startsWith('tester/');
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
    decided: true, // unknown until the first run – never ask before it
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
    return this.set({ enabled: false, decided: true, state: 'off', message: undefined });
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
    return this.exclusive(() => this.run());
  }

  /**
   * Starts (or resumes) the work on a Jira ticket: saves the work of the current branch, then switches to
   * `ticket/<key>` – the existing one, the one on Bitbucket, or a new one from the latest `main` – and syncs it.
   * Uncommitted changes on `main` come along. Errors that the tester can fix are a `paused` status, not a throw.
   */
  async startTicket(key: string): Promise<SyncStatus> {
    if (!TICKET_KEY.test(key)) {
      throw new Error(`"${key}" is not a Jira key like QA-123.`);
    }
    if ((await this.git(['config', '--get', 'cova.sync'])).stdout.trim() !== 'true') {
      throw new Error('Turn on "Keep my work synced" first – Studio then manages the ticket branches.');
    }
    while (this.running) {
      await this.running.catch(() => {});
    }
    return this.exclusive(() => this.switchToTicket(key));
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

  /** Runs `task` as the only git work of this clone; a sync asked for meanwhile follows right after it. */
  private exclusive(task: () => Promise<SyncStatus>): Promise<SyncStatus> {
    const running = task()
      .catch((error: unknown) => this.set({ state: 'error', message: (error as Error).message }))
      .finally(() => {
        if (this.running === running) {
          this.running = undefined;
        }
        if (this.again) {
          this.again = false;
          this.request();
        }
      });
    this.running = running;
    return running;
  }

  private set(patch: Partial<SyncStatus>): SyncStatus {
    this.current = { ...this.current, ...patch };
    if ('branch' in patch) {
      this.current.ticket = ticketOf(this.current.branch);
    }
    this.publish('sync', this.current);
    return this.current;
  }

  /** Reads `cova.sync` and checks that Git is not mid-merge: the base branch, or the status to stop with. */
  private async prepare(): Promise<string | SyncStatus> {
    const setting = (await this.git(['config', '--get', 'cova.sync'])).stdout.trim();
    if (setting !== 'true') {
      return this.set({ enabled: false, decided: setting !== '', state: 'off', message: undefined });
    }
    const base = await this.baseBranch();
    this.set({ enabled: true, decided: true, base });

    const gitDir = (await this.git(['rev-parse', '--absolute-git-dir'])).stdout.trim();
    if (
      gitDir &&
      ['MERGE_HEAD', 'rebase-merge', 'rebase-apply'].some((f) => fs.existsSync(path.join(gitDir, f)))
    ) {
      return this.set({
        state: 'paused',
        message: 'Git is in the middle of a merge. Ask a developer to finish it – sync waits until then.',
      });
    }
    return base;
  }

  private async currentBranch(): Promise<string> {
    return (await this.git(['symbolic-ref', '--short', '-q', 'HEAD'])).stdout.trim();
  }

  private async run(): Promise<SyncStatus> {
    const git = this.git;
    const base = await this.prepare();
    if (typeof base !== 'string') {
      return base;
    }

    const current = await this.currentBranch();
    if (current !== base && !isWorkBranch(current)) {
      return this.set({
        branch: current || undefined,
        state: 'paused',
        message: current
          ? `You are on branch "${current}". Sync only works on ${base} and on ticket/ or tester/ branches.`
          : 'Git is not on a branch. Ask a developer.',
      });
    }
    const changes = await this.localChanges();
    if (this.options.isBusy?.()) {
      this.request(undefined, 60_000);
      return this.set({
        branch: current,
        pending: changes.projects.length,
        outside: changes.outside,
        ...(changes.projects.length ? { state: 'pending', message: 'Waits until the agent is done.' } : {}),
      });
    }

    // nothing of the tester's own on main: just bring main up to date
    if (current === base && !changes.projects.length) {
      this.set({ branch: base, state: 'syncing', pending: 0, outside: changes.outside });
      return this.followBase(base);
    }

    const branch = current === base ? await this.personalBranch() : current;
    if (typeof branch !== 'string') {
      return this.set(branch);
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

    const done = await this.whenGone(branch, base);
    if (done === 'merged') {
      return this.backToBase(branch, base);
    }
    if (done === 'removed') {
      return this.set({
        state: 'paused',
        pending: 0,
        message: `Your branch ${branch} was deleted on Bitbucket without being merged into ${base}. Your work is still here – ask a developer.`,
      });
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
    const head = (await git(['rev-parse', 'HEAD'])).stdout.trim();
    await git(['config', '--local', `branch.${branch}.covaPushed`, head]);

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

  /**
   * Whether the branch is done on Bitbucket: sync pushed it, nothing was committed since, and now it is gone from
   * the remote (Bitbucket deletes the source branch on merge). `merged` when `main` has every file the branch changed
   * as the branch has it – a merge commit and a squash merge alike.
   */
  private async whenGone(branch: string, base: string): Promise<'merged' | 'removed' | undefined> {
    const git = this.git;
    const pushed = (await git(['config', '--get', `branch.${branch}.covaPushed`])).stdout.trim();
    if (!pushed || (await git(['rev-parse', '--verify', '-q', `refs/remotes/origin/${branch}`])).code === 0) {
      return undefined;
    }
    if ((await git(['rev-parse', 'HEAD'])).stdout.trim() !== pushed) {
      return undefined; // new work after the merge: it goes up again as a follow-up
    }
    if ((await git(['rev-parse', '--verify', '-q', `refs/remotes/origin/${base}`])).code !== 0) {
      return undefined;
    }
    const mergeBase = (await git(['merge-base', 'HEAD', `origin/${base}`])).stdout.trim();
    const files = (await git(['diff', '--name-only', mergeBase, 'HEAD'])).stdout.split('\n').filter(Boolean);
    if (!files.length) {
      return 'merged';
    }
    const same = await git(['diff', '--quiet', `origin/${base}`, 'HEAD', '--', ...files]);
    return same.code === 0 ? 'merged' : 'removed';
  }

  /** The branch is merged: back to `main` with the latest changes, and the local branch goes away. */
  private async backToBase(branch: string, base: string): Promise<SyncStatus> {
    const switched = await this.git(['switch', base]);
    if (switched.code !== 0) {
      return this.set({
        state: 'paused',
        pending: 0,
        message: `${branch} is merged, but Git could not switch back to ${base}: ${lastLines(switched)}`,
      });
    }
    await this.git(['branch', '-D', branch]);
    const ticket = ticketOf(branch);
    return this.followBase(
      base,
      `${ticket ? `Your work on ${ticket}` : `Your branch ${branch}`} is merged – you are back on ${base}.`,
      false,
    );
  }

  /** On `main` without own changes: fast-forward to `origin/main`, so the tester always has the latest state. */
  private async followBase(base: string, message?: string, fetchFirst = true): Promise<SyncStatus> {
    const git = this.git;
    if (fetchFirst) {
      const fetch = await git(['fetch', '--prune', 'origin'], { timeout: 120_000 });
      if (fetch.code !== 0) {
        return this.set({ ...explain(fetch, 'download the latest changes'), pending: 0 });
      }
    }
    if ((await git(['rev-parse', '--verify', '-q', `origin/${base}`])).code === 0) {
      const merge = await git(['merge', '--ff-only', `origin/${base}`], { timeout: 120_000 });
      if (merge.code !== 0) {
        return this.set({
          branch: base,
          state: 'paused',
          pending: 0,
          message: `Your copy of ${base} could not take the latest changes: ${lastLines(merge)}. Ask a developer.`,
        });
      }
    }
    return this.set({
      branch: base,
      state: 'synced',
      pending: 0,
      ahead: 0,
      conflicts: [],
      prUrl: undefined,
      message,
      lastSync: this.now(),
    });
  }

  private async switchToTicket(key: string): Promise<SyncStatus> {
    const git = this.git;
    const branch = `ticket/${key}`;
    const base = await this.prepare();
    if (typeof base !== 'string') {
      return base;
    }
    const current = await this.currentBranch();
    if (current === branch) {
      return this.run();
    }
    if (isWorkBranch(current)) {
      // save and upload the work of the branch we leave
      const saved = await this.run();
      if (saved.state !== 'synced') {
        return saved; // a merged branch has brought us back to main – that is 'synced' too
      }
    } else if (current !== base) {
      return this.set({
        state: 'paused',
        message: `You are on branch "${current || '(none)'}". Studio only switches tickets from ${base} or a ticket/ branch.`,
      });
    }

    await git(['fetch', '--prune', 'origin'], { timeout: 120_000 }); // offline: start from what we have
    const has = async (ref: string) => (await git(['rev-parse', '--verify', '-q', ref])).code === 0;
    const start = (await has(`refs/heads/${branch}`))
      ? ['switch', branch]
      : (await has(`refs/remotes/origin/${branch}`))
        ? ['switch', '-c', branch, `origin/${branch}`]
        : ['switch', '-c', branch, (await has(`refs/remotes/origin/${base}`)) ? `origin/${base}` : base];
    const switched = await git(start);
    if (switched.code !== 0) {
      return this.set({
        state: 'paused',
        message: `Could not switch to ${branch}: ${lastLines(switched)}`,
      });
    }
    this.set({ branch, ahead: 0, prUrl: undefined, conflicts: [], message: undefined });
    this.reason = `when work on ${key} started`;
    return this.run();
  }

  /** `main`, or whatever `origin/HEAD` names. */
  private async baseBranch(): Promise<string> {
    const head = (
      await this.git(['symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD'])
    ).stdout.trim();
    return head.startsWith('origin/') ? head.slice('origin/'.length) : 'main';
  }

  /**
   * The tester's fallback branch `tester/<name>` for work on `main` that belongs to no ticket – keeps every local
   * commit and every uncommitted change.
   */
  private async personalBranch(): Promise<string | Partial<SyncStatus>> {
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
