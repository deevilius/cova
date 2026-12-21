/** Lists the package folders (relative to repoRoot) whose dist/ is older than their sources. */
export function stalePackages(repoRoot: string): string[];

/** Whether the web app (packages/studio, built by Vite) is older than its sources; false without the package. */
export function isStudioStale(repoRoot: string): boolean;

/** Path of vite's command-line script as seen from a package folder (follows the "bin" field of vite's package.json). */
export function resolveViteBin(packageDir: string): string;

/** Builds the workspace packages (and the web app) when `cova` runs from a source checkout and is out of date. */
export function ensureBuild(
  cliRoot: string,
  options?: {
    env?: NodeJS.ProcessEnv;
    log?: (message: string) => void;
    build?: (repoRoot: string) => number;
    buildStudio?: (repoRoot: string) => number;
  },
): 'skipped' | 'up-to-date' | 'built' | 'failed';
