import { spawnSync } from 'node:child_process';

import { isProtectedPath } from '../acp/guardrails.js';
import { CliError } from '../output.js';

/** The trailer the git hook adds to commits with changes of a cova ai session (scripts/ai-trailer.mjs). */
export const AI_TRAILER = 'AI-Assisted';

export interface AiCommit {
  sha: string;
  subject: string;
  /** Trailer values, e.g. `cova-healer`. */
  agents: string[];
  files: string[];
  /** Guard-rail files among them (rules, environments, hooks …) – need a person's close look. */
  guardRailFiles: string[];
}

export type Git = (args: string[]) => string;

export function gitIn(root: string): Git {
  return (args) => {
    const result = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
    if (result.status !== 0) {
      throw new CliError(`git ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`);
    }
    return result.stdout;
  };
}

const FIELD = '\x1f';
const RECORD = '\x1e';

/** The AI-assisted commits between the merge base with `base` and HEAD, oldest first. */
export function aiCommits(git: Git, base: string): AiCommit[] {
  const mergeBase = git(['merge-base', 'HEAD', base]).trim();
  const log = git([
    'log',
    '--reverse',
    '--no-merges',
    `--format=%H${FIELD}%s${FIELD}%(trailers:key=${AI_TRAILER},valueonly,separator=%x2C)${RECORD}`,
    `${mergeBase}..HEAD`,
  ]);
  return log
    .split(RECORD)
    .map((record) => record.trim())
    .filter(Boolean)
    .map((record) => record.split(FIELD))
    .filter(([, , trailers]) => Boolean(trailers?.trim()))
    .map(([sha, subject, trailers]) => {
      const files = git(['diff-tree', '--root', '--no-commit-id', '--name-only', '-r', sha!])
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      return {
        sha: sha!,
        subject: subject ?? '',
        agents: trailers!
          .split(',')
          .map((agent) => agent.trim())
          .filter(Boolean),
        files,
        guardRailFiles: files.filter(isProtectedPath),
      };
    });
}

/** A Markdown summary for the reviewer (or a Jenkins build description). */
export function formatAiCommits(commits: AiCommit[], base: string): string {
  if (commits.length === 0) {
    return `No AI-assisted commits since ${base}.`;
  }
  const flagged = commits.filter((commit) => commit.guardRailFiles.length > 0);
  return [
    `## AI-assisted commits since ${base}: ${commits.length}`,
    '',
    ...commits.flatMap((commit) => [
      `- \`${commit.sha.slice(0, 8)}\` ${commit.subject} – ${commit.agents.join(', ')}`,
      ...commit.files.map(
        (file) => `  - ${file}${commit.guardRailFiles.includes(file) ? ' ⚠ guard-rail file' : ''}`,
      ),
    ]),
    '',
    flagged.length > 0
      ? `⚠ ${flagged.length} commit(s) change guard-rail files (rules, environments, hooks …): review them line by line.`
      : 'Review these changes like any other – a person approves, never the author alone.',
  ].join('\n');
}

/**
 * `cova ai commits [<base>] [--strict]` – the commits of this branch that cova ai sessions helped with (their
 * `AI-Assisted` trailer), with the files they change. For the reviewer and for CI on any git host; `--strict`
 * fails when an AI-assisted commit changes a guard-rail file.
 */
export function runAiCommits(
  root: string,
  base: string | undefined,
  { strict = false, git = gitIn(root), print = console.log } = {},
): number {
  const target = base || 'main';
  const commits = aiCommits(git, target);
  print(formatAiCommits(commits, target));
  return strict && commits.some((commit) => commit.guardRailFiles.length > 0) ? 1 : 0;
}
