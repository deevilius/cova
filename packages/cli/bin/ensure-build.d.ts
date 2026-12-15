/** Lists the package folders (relative to repoRoot) whose dist/ is older than their sources. */
export function stalePackages(repoRoot: string): string[];

/** Builds the workspace packages when `cova` runs from a source checkout and dist/ is out of date. */
export function ensureBuild(
  cliRoot: string,
  options?: {
    env?: NodeJS.ProcessEnv;
    log?: (message: string) => void;
    build?: (repoRoot: string) => number;
  },
): 'skipped' | 'up-to-date' | 'built' | 'failed';
