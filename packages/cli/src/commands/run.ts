import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { OUTPUT_DIR, selectEnvironments, stageOutput } from '@comdirect-qa/voight-core/config';

import { CliError } from '../output';
import { loadEnvironments } from '../project';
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
  /** The stage of this run, e.g. `int`. */
  stage: string;
  exitCode: number;
  /** Parsed `target/<stage>/results.json` of this run, if Playwright wrote one. */
  summary?: RunSummary;
}

/** The stages a `--env` selector stands for, in the order of `environments/index.ts` (default: the first one). */
export async function resolveStages(root: string, selector: string | undefined): Promise<string[]> {
  const environments = await loadEnvironments(root);
  try {
    return selectEnvironments(environments, selector).map((environment) => environment.name);
  } catch (error) {
    throw new CliError((error as Error).message);
  }
}

/**
 * `voight run` – runs Playwright Test once per selected stage, one after another, so every stage gets its own
 * reports and history in `target/<stage>/`. No shell-specific syntax.
 */
export async function run(
  root: string,
  options: RunOptions,
  onResult?: (result: RunResult, stages: string[]) => void,
): Promise<RunResult[]> {
  const stages = await resolveStages(root, options.env);
  const results: RunResult[] = [];
  for (const stage of stages) {
    const { args, env } = playwrightInvocation({ ...options, env: stage });
    const started = Date.now();
    const exitCode = await spawnPlaywright(root, args, env);
    const result = { stage, exitCode, summary: readSummary(root, stage, started) };
    results.push(result);
    onResult?.(result, stages);
  }
  return results;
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

/** Output folders of a project's stage: `target/<stage>/…`. */
export function stagePaths(root: string, stage: string) {
  return stageOutput(path.join(root, OUTPUT_DIR), stage);
}

export interface StageReport {
  stage: string;
  /** Absolute path of the report folder. */
  directory: string;
  /** When the report was last written (ms epoch). */
  modified: number;
}

/** The stages of a project that have a report of the given kind, most recent first. */
export function listStageReports(root: string, kind: 'serenity' | 'playwright' = 'serenity'): StageReport[] {
  const target = path.join(root, OUTPUT_DIR);
  if (!fs.existsSync(target)) {
    return [];
  }
  return fs
    .readdirSync(target, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => {
      const paths = stagePaths(root, entry.name);
      const directory = kind === 'serenity' ? paths.serenityReport : paths.playwrightReport;
      const index = path.join(directory, 'index.html');
      return fs.existsSync(index)
        ? { stage: entry.name, directory, modified: fs.statSync(index).mtimeMs }
        : undefined;
    })
    .filter((report): report is StageReport => report !== undefined)
    .sort((a, b) => b.modified - a.modified);
}
