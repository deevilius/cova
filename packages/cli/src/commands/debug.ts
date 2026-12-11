import { type EnvironmentDefinition, selectEnvironments } from '@comdirect-qa/cova-core';

import { CliError, dim, info } from '../output';
import { loadDotenvFiles, loadEnvironments } from '../project';
import { printRunBanner } from '../ui/runContext';
import { playwrightInvocation, spawnPlaywright } from './run';

export interface DebugOptions {
  env?: string;
  browsers?: string;
  /** Spec file or `file:line`, e.g. `spec/web/home.spec.ts:7`. */
  target?: string;
  tags?: string[];
}

/** Arguments for `cova debug`: one headed browser, one worker, no retries, no timeout, Playwright Inspector. */
export function debugInvocation(options: DebugOptions): { args: string[]; env: Record<string, string> } {
  const { args, env } = playwrightInvocation({
    env: firstOf(options.env),
    browsers: firstOf(options.browsers) ?? 'chromium',
    tags: options.tags,
    extraArgs: [
      ...(options.target ? [options.target] : []),
      '--headed',
      '--workers=1',
      '--retries=0',
      '--timeout=0',
    ],
  });
  return { args, env: { ...env, PWDEBUG: '1' } };
}

/** Arguments for `cova ui`: Playwright's UI mode with the selected environments and browsers. */
export function uiInvocation(options: Pick<DebugOptions, 'env' | 'browsers'>) {
  return playwrightInvocation({ env: options.env, browsers: options.browsers, extraArgs: ['--ui'] });
}

/** URL to record with `cova codegen`: `path` relative to the environment's base URL. */
export function codegenUrl(environment: EnvironmentDefinition, path = ''): string {
  if (/^https?:/i.test(path)) {
    return path;
  }
  const base = environment.baseUrl.endsWith('/') ? environment.baseUrl : `${environment.baseUrl}/`;
  return new URL(path.replace(/^\/+/, ''), base).toString();
}

export async function debug(root: string, options: DebugOptions): Promise<number> {
  const { args, env } = debugInvocation(options);
  await printRunBanner([root], env.TEST_ENV, { headed: true });
  info(
    `Debugging ${options.target ?? 'all tests'} in ${env.TEST_ENV ?? 'the default environment'} ${dim('(Playwright Inspector)')}`,
  );
  return spawnPlaywright(root, args, env);
}

export function ui(root: string, options: Pick<DebugOptions, 'env' | 'browsers'>): Promise<number> {
  const { args, env } = uiInvocation(options);
  info(`Opening the Playwright UI mode ${dim('– close the window to return')}`);
  return spawnPlaywright(root, args, env);
}

/** `cova codegen` – records interactions and selectors on a page of the environment. */
export async function codegen(
  root: string,
  options: { env?: string; path?: string; browser?: string },
): Promise<number> {
  const environments = await loadEnvironments(root);
  const [environment] = selectEnvironments(environments, firstOf(options.env));
  if (!environment) {
    throw new CliError('No environment found.');
  }
  loadDotenvFiles(root, [environment.name]);
  const url = codegenUrl(environment, options.path);
  info(`Recording on ${url}`);
  console.log(dim('  Tip: prefer data-testid attributes and roles over CSS classes for stable selectors.'));
  const browser = options.browser ?? 'chromium';
  const target = browser === 'chromium' ? [] : ['--browser', browser];
  return spawnPlaywright(root, ['codegen', ...target, url]);
}

function firstOf(list?: string): string | undefined {
  return list
    ?.split(',')
    .map((item) => item.trim())
    .find(Boolean);
}
