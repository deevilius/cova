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

/**
 * Whether the web app (packages/studio, built by Vite – not part of tsc -b) is older than its sources. False when
 * the repository has no studio package.
 *
 * @param {string} repoRoot
 * @returns {boolean}
 */
export function isStudioStale(repoRoot) {
  const studio = join(repoRoot, 'packages', 'studio');
  if (!existsSync(join(studio, 'package.json'))) return false;
  const built = join(studio, 'dist', 'index.html');
  if (!existsSync(built)) return true;
  const builtAt = statSync(built).mtimeMs;
  return ['src', 'public', 'index.html', 'vite.config.ts', 'package.json'].some((name) => {
    const path = join(studio, name);
    return existsSync(path) && newestFile(path) > builtAt;
  });
}

function newestFile(dir) {
  if (!statSync(dir).isDirectory()) return statSync(dir).mtimeMs;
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
 * @param {{ env?: NodeJS.ProcessEnv, log?: (message: string) => void, build?: (repoRoot: string) => number, buildStudio?: (repoRoot: string) => number }} [options]
 * @returns {'skipped' | 'up-to-date' | 'built' | 'failed'} what happened
 */
export function ensureBuild(cliRoot, options = {}) {
  const {
    env = process.env,
    log = (message) => process.stderr.write(`${message}\n`),
    build = runTsc,
    buildStudio = runVite,
  } = options;
  const repoRoot = join(cliRoot, '..', '..');
  const isCheckout = existsSync(join(cliRoot, 'src')) && existsSync(join(repoRoot, BUILD_CONFIG));
  if (env.COVA_SKIP_BUILD_CHECK === '1' || !isCheckout) return 'skipped';

  const stale = stalePackages(repoRoot);
  const studio = isStudioStale(repoRoot);
  if (stale.length === 0 && !studio) return 'up-to-date';

  if (studio) {
    log('cova: the web app (packages/studio) changed since the last build – building…');
    if (buildStudio(repoRoot) !== 0) {
      log(
        'cova: building the web app failed (see above) – "cova app" uses the previous build, if there is one.',
      );
    }
  }
  if (stale.length === 0) return 'built';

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

/**
 * Path of vite's command-line script as seen from a package folder. vite's "exports" do not list bin/vite.js, so
 * `require.resolve('vite/bin/vite.js')` fails; resolve its package.json and follow the "bin" field instead.
 *
 * @param {string} packageDir folder whose node_modules lookup finds vite
 * @returns {string}
 */
export function resolveViteBin(packageDir) {
  const manifest = createRequire(join(packageDir, 'package.json')).resolve('vite/package.json');
  const { bin } = JSON.parse(readFileSync(manifest, 'utf8'));
  return join(dirname(manifest), typeof bin === 'string' ? bin : bin.vite);
}

function runVite(repoRoot) {
  const studio = join(repoRoot, 'packages', 'studio');
  let vite;
  try {
    vite = resolveViteBin(studio);
  } catch (error) {
    process.stderr.write(`cova: vite not found in packages/studio (${error.message}) – run "npm install".\n`);
    return 1;
  }
  return spawnSync(process.execPath, [vite, 'build'], { cwd: studio, stdio: 'inherit' }).status ?? 1;
}
