import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunMonitor, RunOptions, RunResult } from '../src/commands/run.js';
import type { RunSummary } from '../src/commands/summary.js';
import { exitCodeOf, runProjects, runProjectsMonitored } from '../src/runProjects.js';
import { stripAnsi } from '../src/ui/theme.js';
import type { ProjectInfo } from '../src/workspace.js';

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  board: {
    beginRun: vi.fn(),
    event: vi.fn(),
    output: vi.fn(),
    endRun: vi.fn(),
  },
}));

vi.mock('../src/commands/run.js', () => ({ run: mocks.run }));
vi.mock('../src/ui/runContext.js', () => ({ printRunBanner: vi.fn(async () => {}) }));

const summary = (failed = 0): RunSummary => ({
  passed: 3,
  failed,
  flaky: 0,
  skipped: 0,
  duration: 1000,
  projects: {},
  failures: [],
  flakes: [],
});

const shop: ProjectInfo = { name: 'shop', root: '/repo/projects/shop' };
const api: ProjectInfo = { name: 'api', root: '/repo/projects/api' };

/** run() of a project: one result per stage, with events and output for the monitor. */
function fakeRun(results: Record<string, RunResult[]>) {
  mocks.run.mockImplementation(
    async (
      root: string,
      _options: RunOptions,
      onResult: (result: RunResult, stages: string[]) => void,
      monitor?: RunMonitor,
    ) => {
      const own = results[root] ?? [];
      for (const result of own) {
        if (monitor?.signal?.aborted) {
          break;
        }
        monitor?.onStage?.(result.stage);
        monitor?.onEvent({ type: 'end', status: 'passed', duration: 1 });
        monitor?.onOutput('ok\n');
        onResult(
          result,
          own.map((entry) => entry.stage),
        );
      }
      return own;
    },
  );
}

let output: string[];

beforeEach(() => {
  output = [];
  vi.spyOn(console, 'log').mockImplementation((text: string = '') => void output.push(stripAnsi(text)));
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('runProjects', () => {
  it('runs the projects one after another and prints a result box per run', async () => {
    fakeRun({
      [shop.root]: [
        { stage: 'int', exitCode: 0, summary: summary() },
        { stage: 'abn', exitCode: 1, summary: summary(1) },
      ],
      [api.root]: [{ stage: 'int', exitCode: 0 }],
    });
    const runs = await runProjects([shop, api], { env: 'int,abn' });

    expect(runs.map((run) => [run.project.name, run.stage, run.exitCode])).toEqual([
      ['shop', 'int', 0],
      ['shop', 'abn', 1],
      ['api', 'int', 0],
    ]);
    expect(exitCodeOf(runs)).toBe(1);
    const text = output.join('\n');
    expect(text).toContain('shop · int');
    expect(text).toContain('shop · abn');
    // a run without results.json (e.g. Playwright crashed) gets no box
    expect(text).not.toContain('api · int');
  });

  it('titles a single run as the mission report', async () => {
    fakeRun({ [shop.root]: [{ stage: 'int', exitCode: 0, summary: summary() }] });
    await runProjects([shop], { env: 'int' });
    expect(output.join('\n')).toContain('MISSION REPORT');
  });

  it('reports the runs to the live board of COVA Studio and stops when aborted', async () => {
    fakeRun({
      [shop.root]: [{ stage: 'int', exitCode: 1, summary: summary(1) }],
      [api.root]: [{ stage: 'int', exitCode: 0, summary: summary() }],
    });
    const stop = new AbortController();
    mocks.board.endRun.mockImplementationOnce(() => stop.abort());
    const { runs, summaries } = await runProjectsMonitored(
      [shop, api],
      { env: 'int' },
      mocks.board,
      stop.signal,
    );

    expect(runs.map((run) => [run.project.name, run.exitCode])).toEqual([['shop', 1]]);
    expect(mocks.board.beginRun).toHaveBeenCalledWith('shop', 'int');
    expect(mocks.board.event).toHaveBeenCalledWith({ type: 'end', status: 'passed', duration: 1 });
    expect(mocks.board.output).toHaveBeenCalledWith('ok\n');
    expect(stripAnsi(summaries[0]!)).toContain('shop');
  });
});
