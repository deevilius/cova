import { spawn } from 'node:child_process';
import path from 'node:path';

import { CliError } from '../output';
import { readSummary, type RunSummary } from './summary';

export interface RunOptions {
  env?: string;
  browsers?: string;
  tags?: string[];
  excludeTags?: string[];
  /** Only the tests that failed in the last run. */
  lastFailed?: boolean;
  extraArgs?: string[];
}

/** Builds the Playwright Test arguments and environment variables for `voight run`. */
export function playwrightInvocation(options: RunOptions): { args: string[]; env: Record<string, string> } {
  const args = ['test'];
  const env: Record<string, string> = {};

  if (options.env) {
    env.TEST_ENV = options.env;
  }
  if (options.browsers) {
    env.TEST_BROWSERS = options.browsers;
  }
  if (options.tags?.length) {
    args.push('--grep', tagPattern(options.tags));
  }
  if (options.excludeTags?.length) {
    args.push('--grep-invert', tagPattern(options.excludeTags));
  }
  if (options.lastFailed) {
    args.push('--last-failed');
  }
  args.push(...(options.extraArgs ?? []));

  return { args, env };
}

export interface RunResult {
  exitCode: number;
  /** Parsed `target/results.json` of this run, if Playwright wrote one. */
  summary?: RunSummary;
}

/** `voight run` – runs Playwright Test with environment, browser and tag selection (no shell-specific syntax). */
export async function run(root: string, options: RunOptions): Promise<RunResult> {
  const { args, env } = playwrightInvocation(options);
  const started = Date.now();
  const exitCode = await spawnPlaywright(root, args, env);
  return { exitCode, summary: readSummary(root, started) };
}

/** Runs the Playwright CLI of a project with the terminal attached. */
export function spawnPlaywright(
  root: string,
  args: string[],
  env: Record<string, string> = {},
): Promise<number> {
  const cli = resolvePlaywrightCli(root);
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...env },
    });
    child.on('error', reject);
    child.on('exit', (code, signal) => resolve(signal ? 1 : (code ?? 1)));
  });
}

export function resolvePlaywrightCli(root: string): string {
  try {
    return require.resolve('@playwright/test/cli', { paths: [root] });
  } catch {
    throw new CliError(`@playwright/test is not installed in ${root}. Run "npm install" first.`);
  }
}

function tagPattern(tags: string[]): string {
  return tags
    .flatMap((tag) => tag.split(','))
    .map((tag) => tag.trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('@') ? tag : `@${tag}`))
    .map((tag) => `${tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`)
    .join('|');
}

export const reportDirectories = {
  serenity: path.join('target', 'serenity-report'),
  playwright: path.join('target', 'playwright-report'),
};
