/** Types of self-update.js – the launcher's own files are plain JavaScript, so `cova` starts without a build. */
export interface SelfUpdateOptions {
  env?: NodeJS.ProcessEnv;
  isTTY?: boolean;
  now?: number;
  intervalMs?: number;
  log?: (message: string) => void;
  install?: (repoRoot: string) => number;
}

export function selfUpdate(
  cliRoot: string,
  options?: SelfUpdateOptions,
): 'skipped' | 'up-to-date' | 'updated' | 'behind' | 'failed';
