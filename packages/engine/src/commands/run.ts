import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

import {
  COVA_QUARANTINE,
  isQuarantined,
  OUTPUT_DIR,
  quarantinePattern,
  readQuarantine,
  stageOutput,
} from '@comdirect-qa/cova-core/config';
import type { CovaRunEvent } from '@comdirect-qa/cova-core/reporting';

import { domainPattern } from '../domains.js';
import { killTree } from '../killTree.js';
import { CliError, info } from '../output.js';
import { loadEnvironments, selectStages } from '../project.js';
import { recordTests } from '../quality/testHistory.js';
import { recordRun } from '../ui/history.js';
import { readSummary, type RunSummary } from './summary.js';

export interface RunOptions {
  env?: string;
  browsers?: string;
  tags?: string[];
  excludeTags?: string[];
  /** Only the specs of these domains (`spec/<kind>/<domain>/`). */
  domains?: string[];
  /** Only the tests that failed in the last run. */
  lastFailed?: boolean;
  /** Only the tests in quarantine – to see whether they are stable again. */
  quarantined?: boolean;
  extraArgs?: string[];
}

/** Builds the Playwright Test arguments and environment variables for `cova run`. */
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
  if (options.domains?.length) {
    args.push(domainPattern(options.domains));
  }
  args.push(...(options.extraArgs ?? []));

  return { args, env };
}

/**
 * Follows a run live instead of attaching Playwright to the terminal: its output and the events of the COVA event
 * reporter (over an IPC channel). Aborting the signal stops the run (exit code 130) and skips the next stages.
 */
export interface RunMonitor {
  onStage?(stage: string): void;
  onEvent(event: CovaRunEvent): void;
  onOutput(chunk: string): void;
  signal?: AbortSignal;
}

/** Exit code of a run stopped with Ctrl+C. */
export const STOPPED = 130;

export interface RunResult {
  /** The stage of this run, e.g. `int`. */
  stage: string;
  exitCode: number;
  /** Parsed `target/<stage>/results.json` of this run, if Playwright wrote one. */
  summary?: RunSummary;
}

/** The stages a `--stage` selector stands for, in the order of `environments/index.ts` (default: the first one). */
export async function resolveStages(root: string, selector: string | undefined): Promise<string[]> {
  return selectStages(await loadEnvironments(root), selector, { project: path.basename(root) }).map(
    (environment) => environment.name,
  );
}

/**
 * `cova run` – runs Playwright Test once per selected stage, one after another, so every stage gets its own
 * reports and history in `target/<stage>/`. No shell-specific syntax.
 */
export async function run(
  root: string,
  options: RunOptions,
  onResult?: (result: RunResult, stages: string[]) => void,
  monitor?: RunMonitor,
): Promise<RunResult[]> {
  const stages = await resolveStages(root, options.env);
  const resting = quarantineOf(root);
  const quarantine = options.quarantined ? quarantinePattern(resting) : undefined;
  if (options.quarantined && !quarantine) {
    throw new CliError(`No test of ${path.basename(root)} is in quarantine.`);
  }
  if (resting.length > 0 && !options.quarantined && !monitor) {
    info(
      `${resting.length} unstable ${resting.length === 1 ? 'test is' : 'tests are'} in quarantine and not run – cova run --quarantined runs only these.`,
    );
  }
  const results: RunResult[] = [];
  for (const stage of stages) {
    if (monitor?.signal?.aborted) {
      break;
    }
    const { args, env } = playwrightInvocation({ ...options, env: stage });
    if (quarantine) {
      args.push('--grep', quarantine.source);
      env[COVA_QUARANTINE] = 'off';
    }
    const started = Date.now();
    monitor?.onStage?.(stage);
    const exitCode = await spawnPlaywright(root, args, env, monitor);
    const result = { stage, exitCode, summary: readSummary(root, stage, started) };
    if (result.summary) {
      recordRun(root, stage, result.summary);
      recordTests(root, stage);
    }
    results.push(result);
    onResult?.(result, stages);
  }
  return results;
}

/** The tests of a project that are in quarantine today. */
export function quarantineOf(root: string) {
  try {
    return readQuarantine(root).filter((entry) => isQuarantined(entry));
  } catch (error) {
    throw new CliError((error as Error).message);
  }
}

/** Runs the Playwright CLI of a project – with the terminal attached, or followed by a {@link RunMonitor}. */
export function spawnPlaywright(
  root: string,
  args: string[],
  env: Record<string, string> = {},
  monitor?: RunMonitor,
): Promise<number> {
  const cli = resolvePlaywrightCli(root);
  return new Promise((resolve, reject) => {
    if (!monitor) {
      const child = spawn(process.execPath, [cli, ...args], {
        cwd: root,
        stdio: 'inherit',
        env: { ...process.env, ...env },
      });
      child.on('error', reject);
      child.on('exit', (code, signal) => resolve(signal ? 1 : (code ?? 1)));
      return;
    }
    if (monitor.signal?.aborted) {
      resolve(STOPPED);
      return;
    }
    const child = spawn(process.execPath, [cli, ...args], {
      cwd: root,
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      // COVA_EVENTS: defineCovaConfig adds the event reporter; FORCE_COLOR keeps the colours of the log
      env: { ...process.env, ...env, COVA_EVENTS: 'ipc', FORCE_COLOR: '1' },
    });
    const stop = () => killTree(child);
    monitor.signal?.addEventListener('abort', stop, { once: true });
    child.stdout?.on('data', (chunk: Buffer) => monitor.onOutput(chunk.toString()));
    child.stderr?.on('data', (chunk: Buffer) => monitor.onOutput(chunk.toString()));
    child.on('message', (message) => monitor.onEvent(message as CovaRunEvent));
    child.on('error', reject);
    child.on('exit', (code, signal) => {
      monitor.signal?.removeEventListener('abort', stop);
      resolve(monitor.signal?.aborted ? STOPPED : signal ? 1 : (code ?? 1));
    });
  });
}

export function resolvePlaywrightCli(root: string): string {
  try {
    return createRequire(import.meta.url).resolve('@playwright/test/cli', { paths: [root] });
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
