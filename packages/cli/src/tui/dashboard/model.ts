import type { CovaRunEvent } from '@comdirect-qa/cova-core/reporting';

/** Counts of finished tests (final outcome, retries already settled). */
export interface Counts {
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
}

/** A Playwright project of a run, e.g. `int-chromium`: its own progress bar. */
export interface Lane extends Counts {
  name: string;
  total: number;
}

export interface RunningTest {
  id: string;
  title: string;
  location: string;
  project: string;
  retry: number;
  startedAt: number;
}

export interface FailedTest {
  title: string;
  location: string;
  project: string;
  error?: string;
}

/** One `cova run` of a project in a stage – one Playwright process. */
export interface RunState {
  project: string;
  stage: string;
  status: 'starting' | 'running' | 'done';
  startedAt: number;
  /** Set when the run is done. */
  duration?: number;
  exitCode?: number;
  total: number;
  lanes: Lane[];
  running: RunningTest[];
  failures: FailedTest[];
  /** Attempts that failed and were retried. */
  retries: number;
}

export interface DashboardState {
  runs: RunState[];
  /** Latest complete lines of Playwright's own output (newest last). */
  log: string[];
  /** Output after the last line break, completed by the next chunk. */
  partial: string;
  finished: boolean;
}

/** Lines of Playwright output kept for the log panel. */
export const LOG_LINES = 200;

export const emptyCounts = (): Counts => ({ passed: 0, failed: 0, flaky: 0, skipped: 0 });

export const initialState = (): DashboardState => ({ runs: [], log: [], partial: '', finished: false });

export function beginRun(state: DashboardState, project: string, stage: string, now = Date.now()) {
  const run: RunState = {
    project,
    stage,
    status: 'starting',
    startedAt: now,
    total: 0,
    lanes: [],
    running: [],
    failures: [],
    retries: 0,
  };
  return { ...state, runs: [...state.runs, run] };
}

/** Applies a live event of Playwright to the current (last) run. */
export function applyEvent(state: DashboardState, event: CovaRunEvent, now = Date.now()): DashboardState {
  const current = state.runs.at(-1);
  if (!current) {
    return state;
  }
  return { ...state, runs: [...state.runs.slice(0, -1), applyToRun(current, event, now)] };
}

function applyToRun(run: RunState, event: CovaRunEvent, now: number): RunState {
  switch (event.type) {
    case 'begin':
      return {
        ...run,
        status: 'running',
        total: event.total,
        lanes: event.projects.map((project) => ({
          name: project.name,
          total: project.total,
          ...emptyCounts(),
        })),
      };
    case 'testBegin':
      return {
        ...run,
        running: [
          ...run.running.filter((test) => test.id !== event.id),
          {
            id: event.id,
            title: event.title,
            location: event.location,
            project: event.project,
            retry: event.retry,
            startedAt: now,
          },
        ],
      };
    case 'testEnd': {
      const running = run.running.filter((test) => test.id !== event.id);
      if (event.willRetry) {
        return { ...run, running, retries: run.retries + 1 };
      }
      const lanes = run.lanes.map((lane) =>
        lane.name === event.project ? { ...lane, [event.outcome]: lane[event.outcome] + 1 } : lane,
      );
      const failures =
        event.outcome === 'failed'
          ? [
              ...run.failures,
              { title: event.title, location: event.location, project: event.project, error: event.error },
            ]
          : run.failures;
      return { ...run, running, lanes, failures };
    }
    case 'end':
      return { ...run, running: [] };
  }
}

export function endRun(state: DashboardState, exitCode: number, now = Date.now()): DashboardState {
  const current = state.runs.at(-1);
  if (!current) {
    return state;
  }
  const done: RunState = {
    ...current,
    status: 'done',
    exitCode,
    duration: now - current.startedAt,
    running: [],
  };
  return { ...state, runs: [...state.runs.slice(0, -1), done] };
}

/** Adds output of Playwright to the log, line by line; a partial last line is completed by the next chunk. */
export function appendLog(state: DashboardState, chunk: string): DashboardState {
  const lines = (state.partial + chunk).split(/\r?\n/);
  const partial = lines.pop() ?? '';
  return { ...state, log: [...state.log, ...lines].slice(-LOG_LINES), partial };
}

/** The log as shown: complete lines plus the line being written. */
export const logLines = (state: DashboardState): string[] =>
  state.partial ? [...state.log, state.partial] : state.log;

export const finish = (state: DashboardState): DashboardState => ({ ...state, finished: true });

/** Counts of a run over all its lanes. */
export function countsOf(run: RunState): Counts & { done: number } {
  const counts = run.lanes.reduce(
    (sum, lane) => ({
      passed: sum.passed + lane.passed,
      failed: sum.failed + lane.failed,
      flaky: sum.flaky + lane.flaky,
      skipped: sum.skipped + lane.skipped,
    }),
    emptyCounts(),
  );
  return { ...counts, done: counts.passed + counts.failed + counts.flaky + counts.skipped };
}

/** All failures of all runs, newest run last – the list the dashboard lets you browse. */
export function allFailures(state: DashboardState): Array<FailedTest & { run: string }> {
  return state.runs.flatMap((run) =>
    run.failures.map((failure) => ({ ...failure, run: `${run.project} · ${run.stage}` })),
  );
}
