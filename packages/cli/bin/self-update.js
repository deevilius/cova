// Keeps a tester's checkout on the latest `main` without Git commands (decision 0008).
//
// Many testers never run `git pull`, so their copy of COVA – framework and projects – grows old. On start `cova` looks
// at most once an hour whether `origin/main` has new commits. On `main` with nothing of its own (no local commits; any
// uncommitted change in a file that did not change upstream stays as it is) it fast-forwards, and runs `npm install`
// when the lock file changed. On any other branch it only says how far behind `main` the branch is. It never merges,
// never stashes, never touches a conflict. Offline, CI (Jenkins, GitHub Actions), output that is not a terminal,
// COVA_SKIP_UPDATE=1 and `git config cova.autoUpdate false` skip it.
import { spawnSync } from 'node:child_process';
import { existsSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import process from 'node:process';

const HOUR = 60 * 60 * 1000;
const CI_VARIABLES = ['CI', 'JENKINS_URL', 'BUILD_NUMBER', 'GITHUB_ACTIONS', 'TF_BUILD'];

/**
 * Brings the checkout up to date with `origin/main` when that is safe.
 *
 * @param {string} cliRoot folder of the cli package (the one containing bin/)
 * @param {{ env?: NodeJS.ProcessEnv, isTTY?: boolean, now?: number, intervalMs?: number, log?: (message: string) => void, install?: (repoRoot: string) => number }} [options]
 * @returns {'skipped' | 'up-to-date' | 'updated' | 'behind' | 'failed'} what happened
 */
export function selfUpdate(cliRoot, options = {}) {
  const {
    env = process.env,
    isTTY = Boolean(process.stdout.isTTY),
    now = Date.now(),
    intervalMs = HOUR,
    log = (message) => process.stderr.write(`${message}\n`),
    install = runNpmInstall,
  } = options;
  const repoRoot = join(cliRoot, '..', '..');
  if (
    env.COVA_SKIP_UPDATE === '1' ||
    CI_VARIABLES.some((name) => env[name]) ||
    !isTTY ||
    !existsSync(join(repoRoot, '.git')) ||
    !existsSync(join(cliRoot, 'src'))
  ) {
    return 'skipped';
  }
  const git = (...args) => {
    const result = spawnSync('git', args, {
      cwd: repoRoot,
      encoding: 'utf8',
      timeout: 20_000,
      windowsHide: true,
      env: { ...env, GIT_TERMINAL_PROMPT: '0' },
    });
    return { code: result.status ?? 1, out: (result.stdout ?? '').trim(), err: (result.stderr ?? '').trim() };
  };
  if (git('config', '--get', 'cova.autoUpdate').out === 'false') return 'skipped';

  const gitDir = git('rev-parse', '--absolute-git-dir').out;
  if (!gitDir) return 'skipped';
  const stamp = join(gitDir, 'cova-update-check');
  if (existsSync(stamp) && now - statSync(stamp).mtimeMs < intervalMs) return 'skipped';
  writeFileSync(stamp, `${new Date(now).toISOString()}\n`);

  const originHead = git('symbolic-ref', '--short', '-q', 'refs/remotes/origin/HEAD').out;
  const base = originHead.startsWith('origin/') ? originHead.slice('origin/'.length) : 'main';
  // offline, no remote, no sign-in: try again next time, quietly
  if (git('fetch', '--quiet', 'origin', base).code !== 0) return 'skipped';
  const upstream = `origin/${base}`;
  const behind = Number(git('rev-list', '--count', `HEAD..${upstream}`).out) || 0;
  if (behind === 0) return 'up-to-date';

  const commits = `${behind} new ${behind === 1 ? 'commit' : 'commits'}`;
  const branch = git('symbolic-ref', '--short', '-q', 'HEAD').out;
  if (branch !== base) {
    log(
      branch.startsWith('ticket/') || branch.startsWith('tester/')
        ? `cova: ${base} has ${commits} – COVA Studio brings them into ${branch} with its next sync.`
        : `cova: ${base} has ${commits} that your branch ${branch || '(detached)'} does not have yet (git merge ${upstream}).`,
    );
    return 'behind';
  }
  const ahead = Number(git('rev-list', '--count', `${upstream}..HEAD`).out) || 0;
  if (ahead > 0) {
    log(
      `cova: ${base} has ${commits}, but your ${base} also has ${ahead} of its own – not updated. Ask a developer.`,
    );
    return 'behind';
  }

  const lockBefore = git('rev-parse', 'HEAD:package-lock.json').out;
  const merge = git('merge', '--ff-only', '--quiet', upstream);
  if (merge.code !== 0) {
    log(
      `cova: could not update to the latest ${base} – a file you changed was changed there too. Ask a developer.\n${merge.err}`,
    );
    return 'failed';
  }
  log(`cova: updated to the latest ${base} (${commits}).`);
  if (git('rev-parse', 'HEAD:package-lock.json').out !== lockBefore) {
    log('cova: dependencies changed – running npm install…');
    if (install(repoRoot) !== 0) {
      log('cova: npm install failed (see above) – run it yourself in the repository root.');
      return 'failed';
    }
  }
  return 'updated';
}

function runNpmInstall(repoRoot) {
  const windows = process.platform === 'win32';
  return (
    spawnSync(windows ? 'npm.cmd' : 'npm', ['install', '--no-audit', '--no-fund'], {
      cwd: repoRoot,
      stdio: 'inherit',
      shell: windows,
    }).status ?? 1
  );
}
