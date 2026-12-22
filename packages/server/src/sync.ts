import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { isJiraKey } from '@comdirect-qa/cova-engine/quality/jiraKeys.js';
import { redactUrlCredentials } from '@comdirect-qa/cova-engine/commands/setup.js';
import { branchSlug, commitMessage, isWorkBranch, ticketOf } from './branches.js';
import { changedPaths, explainFailure, type Git, gitIn, lastLines } from './git.js';
import { pullRequestUrl } from './pullRequest.js';

/**
 * Keeps a tester's work in Git without Git. On `main` without own changes Studio just keeps `main` up to date. Work
 * on a Jira ticket happens on a short-lived branch `ticket/<KEY>` that Studio starts from the ticket workspace (work
 * that belongs to no ticket goes to the fallback branch `tester/<name>`): Studio commits the changes in `projects/`,
 * merges the latest `main` into the branch and pushes it – on start, every few minutes, after a chat and after a save
 * in the editor. Once the branch is merged and deleted on Bitbucket, Studio switches back to `main` and removes it.
 * A conflict is never resolved automatically: the merge is aborted, nothing is lost and Studio asks the tester to get
 * help. Opt-in per clone (`git config cova.sync true`); developers keep their own Git.
 * Decisions: docs/decisions/0006-tester-sync.md, docs/decisions/0008-branching.md.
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
  private disposed = false;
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
    if (this.disposed) {
      return;
    }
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
    if (!isJiraKey(key)) {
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

  /** Stops the timers and waits for a sync that runs – ended half-way, Git would leave a lock file behind. */
  async dispose(): Promise<void> {
    this.disposed = true;
    clearInterval(this.interval);
    clearTimeout(this.timer);
    await this.running?.catch(() => {});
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
      const failed = await this.commit(changes.projects);
      if (failed) {
        return failed;
      }
    }

    const fetch = await git(['fetch', '--prune', 'origin'], { timeout: 120_000 });
    if (fetch.code !== 0) {
      return this.set({ ...explainFailure(fetch, 'download the latest changes'), pending: 0 });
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

    return (await this.mergeLatest(branch, base)) ?? this.upload(branch, base);
  }

  /** Commits the changes in `projects/`; the status to stop with when that fails. */
  private async commit(files: string[]): Promise<SyncStatus | undefined> {
    await this.git(['add', '-A', '--', 'projects']);
    const commit = await this.git(['commit', '-m', commitMessage(files, this.reason), '--', 'projects'], {
      timeout: 180_000,
    });
    if (commit.code !== 0) {
      return this.set({
        state: 'error',
        message: `Could not save your changes in Git: ${lastLines(commit)}`,
      });
    }
    this.reason = undefined;
    return undefined;
  }

  /**
   * Merges what others pushed to the branch and to `main`. A conflict aborts the merge; the status to stop with names
   * the files.
   */
  private async mergeLatest(branch: string, base: string): Promise<SyncStatus | undefined> {
    for (const upstream of [`origin/${branch}`, `origin/${base}`]) {
      if (!(await this.has(upstream))) {
        continue;
      }
      const merge = await this.git(['merge', '--no-edit', upstream], { timeout: 120_000 });
      if (merge.code !== 0) {
        const conflicts = await this.changedFiles('--diff-filter=U');
        await this.git(['merge', '--abort']);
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
    return undefined;
  }

  /** Pushes the branch, remembers what was pushed (for {@link whenGone}) and offers the pull request. */
  private async upload(branch: string, base: string): Promise<SyncStatus> {
    const git = this.git;
    const push = await git(['push', '-u', 'origin', `HEAD:refs/heads/${branch}`], { timeout: 600_000 });
    if (push.code !== 0) {
      return this.set({ ...explainFailure(push, 'upload your work'), pending: 0 });
    }
    const head = (await git(['rev-parse', 'HEAD'])).stdout.trim();
    await git(['config', '--local', `branch.${branch}.covaPushed`, head]);

    const ahead = await this.changedFiles(`origin/${base}...HEAD`);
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

  /** Whether git knows a ref, e.g. `origin/main`. */
  private async has(ref: string): Promise<boolean> {
    return (await this.git(['rev-parse', '--verify', '-q', ref])).code === 0;
  }

  /** The files `git diff --name-only` lists for these arguments. */
  private async changedFiles(...args: string[]): Promise<string[]> {
    return (await this.git(['diff', '--name-only', ...args])).stdout.split('\n').filter(Boolean);
  }

  /**
   * Whether the branch is done on Bitbucket: sync pushed it, nothing was committed since, and now it is gone from
   * the remote (Bitbucket deletes the source branch on merge). `merged` when `main` has every file the branch changed
   * as the branch has it – a merge commit and a squash merge alike.
   */
  private async whenGone(branch: string, base: string): Promise<'merged' | 'removed' | undefined> {
    const git = this.git;
    const pushed = (await git(['config', '--get', `branch.${branch}.covaPushed`])).stdout.trim();
    if (!pushed || (await this.has(`refs/remotes/origin/${branch}`))) {
      return undefined;
    }
    if ((await git(['rev-parse', 'HEAD'])).stdout.trim() !== pushed) {
      return undefined; // new work after the merge: it goes up again as a follow-up
    }
    if (!(await this.has(`refs/remotes/origin/${base}`))) {
      return undefined;
    }
    const mergeBase = (await git(['merge-base', 'HEAD', `origin/${base}`])).stdout.trim();
    const files = await this.changedFiles(mergeBase, 'HEAD');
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
        return this.set({ ...explainFailure(fetch, 'download the latest changes'), pending: 0 });
      }
    }
    if (await this.has(`origin/${base}`)) {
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
    const start = (await this.has(`refs/heads/${branch}`))
      ? ['switch', branch]
      : (await this.has(`refs/remotes/origin/${branch}`))
        ? ['switch', '-c', branch, `origin/${branch}`]
        : ['switch', '-c', branch, (await this.has(`refs/remotes/origin/${base}`)) ? `origin/${base}` : base];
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
    const exists = await this.has(`refs/heads/${branch}`);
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
