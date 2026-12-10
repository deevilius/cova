import { spawn } from 'node:child_process';
import path from 'node:path';

import { CliError } from '../output';

export interface RunOptions {
  env?: string;
  browsers?: string;
  tags?: string[];
  excludeTags?: string[];
  extraArgs?: string[];
}

/** Builds the Playwright Test arguments and environment variables for `tyrell run`. */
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
  args.push(...(options.extraArgs ?? []));

  return { args, env };
}

/** `tyrell run` – runs Playwright Test with environment, browser and tag selection (no shell-specific syntax). */
export function run(root: string, options: RunOptions): Promise<number> {
  const { args, env } = playwrightInvocation(options);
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
