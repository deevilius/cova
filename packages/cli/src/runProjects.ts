import path from 'node:path';

import { run, type RunMonitor, type RunOptions } from './commands/run.js';
import { formatSummary, type RunSummary } from './commands/summary.js';
import { loadEnvironments, ownStages } from './project.js';
import type { Dashboard } from './tui/dashboard/index.js';
import { printRunBanner } from './ui/runContext.js';
import { heading, style, symbols, voice } from './ui/theme.js';
import type { ProjectInfo } from './workspace.js';

export interface ProjectRun {
  project: ProjectInfo;
  stage: string;
  exitCode: number;
  summary?: RunSummary;
}

export interface RunView {
  /** Live dashboard (Ink) instead of Playwright's own output – only at a terminal. */
  dashboard?: boolean;
}

/** Playwright arguments that need the terminal themselves, so the dashboard steps aside. */
const TERMINAL_ARGS = ['--ui', '--debug'];

/** Whether a run can be shown in the dashboard: at a terminal, not asked for plain output, no `--ui` / `--debug`. */
export function canUseDashboard(
  options: RunOptions,
  { interactive, plain }: { interactive: boolean; plain?: boolean },
): boolean {
  return (
    interactive &&
    !plain &&
    Boolean(process.stdout.isTTY) &&
    !(options.extraArgs ?? []).some((arg) => TERMINAL_ARGS.includes(arg))
  );
}

/**
 * Runs the tests of one or more projects one after another, each stage as its own run (own reports and
 * history in `target/<stage>/`), each followed by its result box.
 */
export async function runProjects(
  projects: ProjectInfo[],
  options: RunOptions,
  view: RunView = {},
): Promise<ProjectRun[]> {
  await printRunBanner(
    projects.map((project) => project.root),
    options.env,
    { extraArgs: options.extraArgs },
  );
  return view.dashboard ? runWithDashboard(projects, options) : runPlain(projects, options);
}

function summaryTitle(
  projects: ProjectInfo[],
  project: ProjectInfo,
  stages: string[],
  stage: string,
): string {
  const title = [projects.length > 1 ? project.name : '', stages.length > 1 ? stage : '']
    .filter(Boolean)
    .join(' · ');
  return title || voice.missionReport;
}

async function runPlain(projects: ProjectInfo[], options: RunOptions): Promise<ProjectRun[]> {
  const runs: ProjectRun[] = [];
  for (const project of projects) {
    if (projects.length > 1) {
      console.log(
        `\n${heading(project.name)} ${style.dim(path.relative(process.cwd(), project.root) || '.')}\n`,
      );
    }
    await run(project.root, options, (result, stages) => {
      runs.push({ project, ...result });
      if (result.summary) {
        const title = summaryTitle(projects, project, stages, result.stage);
        console.log(
          `\n${formatSummary(result.summary, { title, stage: result.stage, project: project.name })}\n`,
        );
      }
    });
  }
  return runs;
}

/** What follows a run live: the dashboard of `cova run`, or the live screen of the app. */
export type RunBoard = Pick<Dashboard, 'beginRun' | 'event' | 'output' | 'endRun'>;

/**
 * Runs the projects one after another, each stage as its own run, reported to a {@link RunBoard}. Returns the runs
 * and their result boxes; an aborted signal skips the remaining runs.
 */
export async function runProjectsMonitored(
  projects: ProjectInfo[],
  options: RunOptions,
  board: RunBoard,
  signal: AbortSignal,
  stages?: Record<string, string | undefined>,
): Promise<{ runs: ProjectRun[]; summaries: string[] }> {
  const runs: ProjectRun[] = [];
  const summaries: string[] = [];
  for (const project of projects) {
    if (signal.aborted) {
      break;
    }
    const monitor: RunMonitor = {
      onStage: (stage) => board.beginRun(project.name, stage),
      onEvent: (event) => board.event(event),
      onOutput: (chunk) => board.output(chunk),
      signal,
    };
    await run(
      project.root,
      stages && project.name in stages ? { ...options, env: stages[project.name] } : options,
      (result, stages) => {
        runs.push({ project, ...result });
        board.endRun(result.exitCode);
        if (result.summary) {
          const title = summaryTitle(projects, project, stages, result.stage);
          summaries.push(
            formatSummary(result.summary, { title, stage: result.stage, project: project.name }),
          );
        }
      },
      monitor,
    );
  }
  return { runs, summaries };
}

/**
 * Fits the stages of a run to each project, for a run of several projects whose stages differ (`int` for the one,
 * `test` for the other): projects without any of the stages are left out. `stages` is set only where a project
 * runs other stages than the selector names; a project whose stages cannot be read keeps the selector.
 */
export async function fitStages(
  projects: ProjectInfo[],
  selector: string | undefined,
): Promise<{ projects: ProjectInfo[]; skipped: ProjectInfo[]; stages?: Record<string, string | undefined> }> {
  if (projects.length < 2 || !selector) {
    return { projects, skipped: [] };
  }
  const fitted = await Promise.all(
    projects.map(async (project) => {
      try {
        return { project, ...ownStages(await loadEnvironments(project.root), selector) };
      } catch {
        return { project, env: selector, none: false };
      }
    }),
  );
  const running = fitted.filter((fit) => !fit.none);
  const differs = running.some((fit) => fit.env !== selector);
  return {
    projects: running.map((fit) => fit.project),
    skipped: fitted.filter((fit) => fit.none).map((fit) => fit.project),
    ...(differs ? { stages: Object.fromEntries(running.map((fit) => [fit.project.name, fit.env])) } : {}),
  };
}

/** The same runs, followed live in the dashboard; the result boxes follow once all runs are done. */
async function runWithDashboard(projects: ProjectInfo[], options: RunOptions): Promise<ProjectRun[]> {
  const { startDashboard } = await import('./tui/dashboard/index.js');
  const board = startDashboard();
  const stop = new AbortController();
  board.onInterrupt(() => stop.abort());

  let result: { runs: ProjectRun[]; summaries: string[] };
  try {
    result = await runProjectsMonitored(projects, options, board, stop.signal);
  } finally {
    await board.finish();
  }
  const { runs, summaries } = result;
  for (const summary of summaries) {
    console.log(`\n${summary}\n`);
  }
  if (stop.signal.aborted) {
    console.log(style.yellow(`${symbols.skip} Stopped – remaining runs were not started.`));
  }
  return runs;
}

export function exitCodeOf(runs: ProjectRun[]): number {
  return runs.reduce((code, current) => Math.max(code, current.exitCode), 0);
}

/** The command line that repeats a run, shown by the interactive mode for copy & paste. */
export function commandLine(projects: string[], options: RunOptions): string {
  const quote = (value: string) => (/^[\w@,.\-/:]+$/.test(value) ? value : `"${value}"`);
  return [
    'cova run',
    projects.length > 0 ? `-p ${quote(projects.join(','))}` : '',
    options.env ? `--stage ${quote(options.env)}` : '',
    options.browsers ? `--browsers ${quote(options.browsers)}` : '',
    ...(options.tags ?? []).map((tag) => `--tag ${quote(tag)}`),
    options.lastFailed ? '--last-failed' : '',
    ...(options.extraArgs?.length ? ['--', ...options.extraArgs.map(quote)] : []),
  ]
    .filter(Boolean)
    .join(' ');
}
