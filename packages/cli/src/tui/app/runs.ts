import type { RunOptions } from '../../commands/run.js';
import { commandLine } from '../../runProjects.js';
import { readMemory } from '../../ui/memory.js';
import type { ProjectInfo } from '../../workspace.js';
import { collectRuns } from '../results/model.js';
import { runLine } from '../results/Results.js';
import { sessionProjects } from './model.js';
import type { AppStore } from './store.js';

/** One line about the most recent run of the projects, e.g. `✔ shop · int  ✔ 10 …`. */
export function lastRunLine(projects: ProjectInfo[]): string | undefined {
  const [latest] = collectRuns(projects);
  return latest ? runLine(latest) : undefined;
}

/** The last run remembered on disk, if its projects still exist: what "Repeat last run" starts. */
export function rememberedRun(
  known: ProjectInfo[],
): { projects: ProjectInfo[]; options: RunOptions; command: string } | undefined {
  const memory = readMemory();
  const projects = (memory.projects ?? [])
    .map((name) => known.find((project) => project.name === name))
    .filter((project): project is ProjectInfo => project !== undefined);
  if (projects.length === 0 || projects.length !== memory.projects?.length) {
    return undefined;
  }
  const options: RunOptions = { env: memory.stage, browsers: memory.browsers, tags: memory.tags };
  return { projects, options, command: commandLine(memory.projects, options) };
}

/** Refreshes the "last run" line of the sidebar, e.g. after a run. */
export function refreshLastRun(store: AppStore): void {
  store.set((state) => ({ ...state, lastRun: lastRunLine(sessionProjects(state)) }));
}
