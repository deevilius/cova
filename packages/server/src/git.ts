import { execFile } from 'node:child_process';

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

/** The last three lines of what git said, on one line. */
export function lastLines(result: GitResult): string {
  return `${result.stderr}\n${result.stdout}`
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(-3)
    .join(' · ');
}

const NETWORK =
  /could not resolve host|unable to access|connection (timed out|refused)|network is unreachable|could not read from remote|timed out/i;
const AUTH = /authentication failed|permission denied|403|401|invalid credentials|could not read username/i;

/** One line that explains a failed git command to a tester. */
export function explainFailure(
  result: GitResult,
  what: string,
): { state: 'offline' | 'error'; message: string } {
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
  return { state: 'error', message: `Could not ${what}: ${lastLines(result) || 'git failed'}` };
}
