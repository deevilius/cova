import path from 'node:path';

import { run, type RunMonitor, type RunOptions } from './commands/run.js';
import { formatSummary, type RunSummary } from './commands/summary.js';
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
        console.log(`\n${formatSummary(result.summary, { title, stage: result.stage })}\n`);
      }
    });
  }
  return runs;
}

/** The same runs, followed live in the dashboard; the result boxes follow once all runs are done. */
async function runWithDashboard(projects: ProjectInfo[], options: RunOptions): Promise<ProjectRun[]> {
  const { startDashboard } = await import('./tui/dashboard/index.js');
  const board = startDashboard();
  const stop = new AbortController();
  board.onInterrupt(() => stop.abort());

  const runs: ProjectRun[] = [];
  const summaries: string[] = [];
  try {
    for (const project of projects) {
      if (stop.signal.aborted) {
        break;
      }
      const monitor: RunMonitor = {
        onStage: (stage) => board.beginRun(project.name, stage),
        onEvent: (event) => board.event(event),
        onOutput: (chunk) => board.output(chunk),
        signal: stop.signal,
      };
      await run(
        project.root,
        options,
        (result, stages) => {
          runs.push({ project, ...result });
          board.endRun(result.exitCode);
          if (result.summary) {
            const title = summaryTitle(projects, project, stages, result.stage);
            summaries.push(formatSummary(result.summary, { title, stage: result.stage }));
          }
        },
        monitor,
      );
    }
  } finally {
    await board.finish();
  }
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
