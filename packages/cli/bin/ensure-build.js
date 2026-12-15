// Keeps dist/ in step with the sources when `cova` runs from a git checkout of this repository.
//
// After a pull, merge or branch switch the TypeScript sources are newer than the compiled dist/ that `cova` loads.
// Instead of asking everyone to run `npm run build` by hand, the launcher compares file times on every start (a few
// milliseconds) and runs the incremental `tsc -b` only when a package is out of date. An installed package (no
// sources next to it) and COVA_SKIP_BUILD_CHECK=1 skip the check.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import process from 'node:process';

const BUILD_CONFIG = 'tsconfig.build.json';

/**
 * Lists the package folders whose dist/ is older than their sources.
 *
 * @param {string} repoRoot folder with the root tsconfig.build.json
 * @returns {string[]} the stale package folders, relative to repoRoot
 */
export function stalePackages(repoRoot) {
  const config = JSON.parse(readFileSync(join(repoRoot, BUILD_CONFIG), 'utf8'));
  return (config.references ?? [])
    .map((reference) => dirname(reference.path))
    .filter((packageDir) => isStale(join(repoRoot, packageDir)));
}

function isStale(packageDir) {
  const buildInfo = join(packageDir, 'dist', '.tsbuildinfo');
  if (!existsSync(buildInfo)) return true;
  const builtAt = statSync(buildInfo).mtimeMs;
  const config = join(packageDir, BUILD_CONFIG);
  if (existsSync(config) && statSync(config).mtimeMs > builtAt) return true;
  return newestFile(join(packageDir, 'src')) > builtAt;
}

function newestFile(dir) {
  let newest = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    newest = Math.max(newest, entry.isDirectory() ? newestFile(path) : statSync(path).mtimeMs);
  }
  return newest;
}

/**
 * Builds the workspace packages when `cova` runs from a source checkout and dist/ is out of date.
 *
 * @param {string} cliRoot folder of the cli package (the one containing bin/)
 * @param {{ env?: NodeJS.ProcessEnv, log?: (message: string) => void, build?: (repoRoot: string) => number }} [options]
 * @returns {'skipped' | 'up-to-date' | 'built' | 'failed'} what happened
 */
export function ensureBuild(cliRoot, options = {}) {
  const {
    env = process.env,
    log = (message) => process.stderr.write(`${message}\n`),
    build = runTsc,
  } = options;
  const repoRoot = join(cliRoot, '..', '..');
  const isCheckout = existsSync(join(cliRoot, 'src')) && existsSync(join(repoRoot, BUILD_CONFIG));
  if (env.COVA_SKIP_BUILD_CHECK === '1' || !isCheckout) return 'skipped';

  const stale = stalePackages(repoRoot);
  if (stale.length === 0) return 'up-to-date';

  log(`cova: sources changed since the last build (${stale.join(', ')}) – building…`);
  if (build(repoRoot) === 0) return 'built';

  log(
    existsSync(join(cliRoot, 'dist', 'cli.js'))
      ? 'cova: build failed (see above) – starting with the previous build.'
      : 'cova: build failed (see above) – fix the errors or run "npm run build" in the repository root.',
  );
  return 'failed';
}

function runTsc(repoRoot) {
  const tsc = createRequire(join(repoRoot, 'package.json')).resolve('typescript/bin/tsc');
  return (
    spawnSync(process.execPath, [tsc, '-b', BUILD_CONFIG], { cwd: repoRoot, stdio: 'inherit' }).status ?? 1
  );
}
