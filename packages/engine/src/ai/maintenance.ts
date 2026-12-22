import { spawnSync } from 'node:child_process';

import { CliError } from '../output.js';

/**
 * Branches a maintenance session never runs on: the shared ones. Guard-rail changes go through a branch and its
 * review, never straight onto them.
 */
export const SHARED_BRANCH = /^(?:main|master|develop|release(?:[/-].*)?|HEAD)$/;

export type CurrentBranch = (root: string) => string | undefined;

export function currentBranch(root: string): string | undefined {
  const result = spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' });
  return result.status === 0 ? result.stdout.trim() : undefined;
}

/**
 * The checks before `cova ai … --maintain` starts: a person at a terminal (the chat inside cova, where cova sees
 * every step), on a working branch of its own. The flag is the only way in – no environment variable, no setting,
 * no file can switch a session into maintenance. Returns the branch.
 */
export function maintenanceBranch(
  root: string,
  { interactive, branch = currentBranch }: { interactive: boolean; branch?: CurrentBranch },
): string {
  if (!interactive) {
    throw new CliError(
      '--maintain needs a terminal: a person starts a maintenance session and answers every guard-rail change.',
      2,
    );
  }
  const name = branch(root);
  if (!name) {
    throw new CliError(
      '--maintain needs a git repository: guard-rail changes go through a branch and its review.',
      2,
    );
  }
  if (SHARED_BRANCH.test(name)) {
    throw new CliError(
      `--maintain does not run on ${name === 'HEAD' ? 'a detached HEAD' : `the shared branch "${name}"`}. ` +
        'Create a branch first, e.g. git switch -c chore/agent-rules, and merge it through a reviewed pull request.',
      2,
    );
  }
  return name;
}

/** What the agent is told at the start of a maintenance session – its rules otherwise forbid these changes. */
export function maintenancePrompt(branch: string): string {
  return [
    `This is a maintenance session on branch "${branch}", started by the tester with cova ai --maintain.`,
    'For this session you may change guard-rail files – rules, skills and agents in .github/, .vscode/settings.json,',
    'environments, git hooks, scripts and the guard rails in packages/engine and packages/server – when the task needs it. Every such change',
    'is shown to the tester, who decides it; say in one sentence why you need it.',
    'Still never: .env files, the audit log in target/ai-audit/, files outside the repository, --no-verify or HUSKY=0,',
    'playwright-cli directly, production environments.',
  ].join(' ');
}
