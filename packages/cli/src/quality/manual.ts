import type { OctaneRun } from '@comdirect-qa/cova-integrations';

import type { LibraryCase } from '../commands/library.js';

/**
 * Manual testing (plan phase 4): manual cases are executed in Octane – the record with the evidence – and COVA shows
 * the worklist: which manual case of a release is not in Octane, not run on the stage yet, passed, failed or blocked,
 * with links into Octane and the steps to read along. COVA writes nothing to Octane here.
 */

export type ManualState = 'not-in-octane' | 'not-run' | 'open' | 'passed' | 'failed' | 'blocked';

export const MANUAL_STATES: ManualState[] = [
  'not-in-octane',
  'not-run',
  'open',
  'failed',
  'blocked',
  'passed',
];

export interface ManualRun {
  id: string;
  status: string;
  started?: string;
  release?: string;
  environment: string[];
  /** Whether the run was on the stage of the worklist (an environment value equal to its name). */
  onStage: boolean;
  url?: string;
}

export interface ManualCase {
  id: string;
  project: string;
  title: string;
  capability: string;
  priority: string;
  status: string;
  octane?: string;
  /** The case changed since its publish – Octane may show older steps. */
  drift: boolean;
  testUrl?: string;
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
  /** Relative to the repository, forward slashes. */
  file: string;
  state: ManualState;
  /** The run the state comes from: the newest on the stage, without a stage the newest at all. */
  run?: ManualRun;
  /** The newest runs, newest first. */
  runs: ManualRun[];
}

/** Whether an Octane run was on a stage: one of its environment values (`Stage: ABN`) is the stage name. */
export function runOnStage(run: Pick<OctaneRun, 'environment'>, stage: string | undefined): boolean {
  if (!stage) {
    return true;
  }
  const wanted = stage.trim().toLowerCase();
  return run.environment.some((entry) => {
    const value = entry.includes(':') ? entry.slice(entry.lastIndexOf(':') + 1) : entry;
    return value.trim().toLowerCase() === wanted;
  });
}

/** The state of a run's native status: `Passed`, `Failed`, `Blocked` – anything else is still open. */
export function stateOfStatus(status: string): ManualState {
  const normal = status.trim().toLowerCase();
  if (normal === 'passed') {
    return 'passed';
  }
  if (normal === 'failed') {
    return 'failed';
  }
  return normal === 'blocked' ? 'blocked' : 'open';
}

/** The manual cases of a scope with their Octane state on a stage. */
export function manualWorklist(
  cases: Array<LibraryCase & { project: string }>,
  runs: Map<string, OctaneRun[]> | undefined,
  options: {
    stage?: string;
    /** Links into Octane; undefined while Octane is not connected. */
    url?: (type: 'test' | 'run', id: string) => string;
  } = {},
): ManualCase[] {
  return cases
    .filter((testCase) => testCase.kind === 'manual' && testCase.status !== 'obsolete')
    .map((testCase) => {
      const all: ManualRun[] = (testCase.octane ? (runs?.get(testCase.octane) ?? []) : []).map((run) => ({
        id: run.id,
        status: run.status,
        environment: run.environment,
        onStage: runOnStage(run, options.stage),
        ...(run.started ? { started: run.started } : {}),
        ...(run.release ? { release: run.release } : {}),
        ...(options.url ? { url: options.url('run', run.id) } : {}),
      }));
      const run = all.find((entry) => entry.onStage);
      const state: ManualState = !testCase.octane
        ? 'not-in-octane'
        : run
          ? stateOfStatus(run.status)
          : 'not-run';
      return {
        id: testCase.id,
        project: testCase.project,
        title: testCase.title,
        capability: testCase.capability,
        priority: testCase.priority,
        status: testCase.status,
        drift: Boolean(testCase.octane && testCase.octaneHash && testCase.octaneHash !== testCase.hash),
        preconditions: testCase.preconditions,
        steps: testCase.steps,
        expectedResults: testCase.expectedResults,
        file: `projects/${testCase.project}/${testCase.file}`,
        state,
        runs: all,
        ...(testCase.octane ? { octane: testCase.octane } : {}),
        ...(testCase.octane && options.url ? { testUrl: options.url('test', testCase.octane) } : {}),
        ...(run ? { run } : {}),
      };
    });
}

/** How many cases are in each state. */
export function manualCounts(cases: ManualCase[]): Record<ManualState, number> {
  const counts = Object.fromEntries(MANUAL_STATES.map((state) => [state, 0])) as Record<ManualState, number>;
  cases.forEach((testCase) => counts[testCase.state]++);
  return counts;
}
