import path from 'node:path';

import { printRunBanner } from './ui/runContext.js';
import { heading, style, voice } from './ui/theme.js';
import type { ProjectInfo } from './workspace.js';
import { run, type RunOptions } from './commands/run.js';
import { formatSummary, type RunSummary } from './commands/summary.js';

export interface ProjectRun {
  project: ProjectInfo;
  stage: string;
  exitCode: number;
  summary?: RunSummary;
}

/**
 * Runs the tests of one or more projects one after another, each stage as its own run (own reports and
 * history in `target/<stage>/`), each followed by its result box.
 */
export async function runProjects(projects: ProjectInfo[], options: RunOptions): Promise<ProjectRun[]> {
  const runs: ProjectRun[] = [];
  await printRunBanner(
    projects.map((project) => project.root),
    options.env,
    { extraArgs: options.extraArgs },
  );
  for (const project of projects) {
    if (projects.length > 1) {
      console.log(
        `\n${heading(project.name)} ${style.dim(path.relative(process.cwd(), project.root) || '.')}\n`,
      );
    }
    await run(project.root, options, (result, stages) => {
      runs.push({ project, ...result });
      if (result.summary) {
        const title = [projects.length > 1 ? project.name : '', stages.length > 1 ? result.stage : '']
          .filter(Boolean)
          .join(' · ');
        console.log(
          `\n${formatSummary(result.summary, { title: title || voice.missionReport, stage: result.stage })}\n`,
        );
      }
    });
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
  ]
    .filter(Boolean)
    .join(' ');
}
