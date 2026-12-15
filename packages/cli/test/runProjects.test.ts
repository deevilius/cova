import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunMonitor, RunOptions, RunResult } from '../src/commands/run.js';
import type { RunSummary } from '../src/commands/summary.js';
import { canUseDashboard, exitCodeOf, runProjects } from '../src/runProjects.js';
import { stripAnsi } from '../src/ui/theme.js';
import type { ProjectInfo } from '../src/workspace.js';

const mocks = vi.hoisted(() => ({
  run: vi.fn(),
  board: {
    beginRun: vi.fn(),
    event: vi.fn(),
    output: vi.fn(),
    endRun: vi.fn(),
    onInterrupt: vi.fn(),
    finish: vi.fn(async () => {}),
  },
}));

vi.mock('../src/commands/run.js', () => ({ run: mocks.run }));
vi.mock('../src/ui/runContext.js', () => ({ printRunBanner: vi.fn(async () => {}) }));
vi.mock('../src/tui/dashboard/index.js', () => ({ startDashboard: () => mocks.board }));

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

  it('follows the runs in the dashboard and prints the boxes once it is done', async () => {
    fakeRun({
      [shop.root]: [{ stage: 'int', exitCode: 1, summary: summary(1) }],
      [api.root]: [{ stage: 'int', exitCode: 0, summary: summary() }],
    });
    mocks.board.finish.mockImplementation(async () => {
      output.push('<dashboard finished>');
    });
    const runs = await runProjects([shop, api], { env: 'int' }, { dashboard: true });

    expect(runs).toHaveLength(2);
    expect(mocks.board.beginRun.mock.calls).toEqual([
      ['shop', 'int'],
      ['api', 'int'],
    ]);
    expect(mocks.board.event).toHaveBeenCalledWith({ type: 'end', status: 'passed', duration: 1 });
    expect(mocks.board.output).toHaveBeenCalledWith('ok\n');
    expect(mocks.board.endRun.mock.calls).toEqual([[1], [0]]);
    const finished = output.indexOf('<dashboard finished>');
    expect(finished).toBeGreaterThanOrEqual(0);
    expect(output.slice(finished).join('\n')).toContain('╭─ shop ─');
  });

  it('stops the remaining projects after Ctrl+C in the dashboard', async () => {
    fakeRun({
      [shop.root]: [{ stage: 'int', exitCode: 130 }],
      [api.root]: [{ stage: 'int', exitCode: 0 }],
    });
    let interrupt = () => {};
    mocks.board.onInterrupt.mockImplementation((handler: () => void) => {
      interrupt = handler;
    });
    mocks.board.endRun.mockImplementationOnce(() => interrupt());

    const runs = await runProjects([shop, api], { env: 'int' }, { dashboard: true });

    expect(runs.map((run) => run.project.name)).toEqual(['shop']);
    expect(mocks.board.finish).toHaveBeenCalled();
    expect(output.join('\n')).toContain('Stopped – remaining runs were not started.');
  });

  it('ends the dashboard also when a run throws', async () => {
    mocks.run.mockRejectedValue(new Error('Playwright not installed'));
    await expect(runProjects([shop], { env: 'int' }, { dashboard: true })).rejects.toThrow(
      'Playwright not installed',
    );
    expect(mocks.board.finish).toHaveBeenCalled();
  });
});

describe('canUseDashboard', () => {
  const tty = process.stdout.isTTY;
  afterEach(() => {
    process.stdout.isTTY = tty;
  });

  it('is used at a terminal unless plain output is asked for or Playwright needs the terminal', () => {
    process.stdout.isTTY = true;
    expect(canUseDashboard({}, { interactive: true })).toBe(true);
    expect(canUseDashboard({}, { interactive: false })).toBe(false);
    expect(canUseDashboard({}, { interactive: true, plain: true })).toBe(false);
    expect(canUseDashboard({ extraArgs: ['--ui'] }, { interactive: true })).toBe(false);
    expect(canUseDashboard({ extraArgs: ['--debug'] }, { interactive: true })).toBe(false);
    expect(canUseDashboard({ extraArgs: ['web/cart.spec.ts:9'] }, { interactive: true })).toBe(true);
    process.stdout.isTTY = false;
    expect(canUseDashboard({}, { interactive: true })).toBe(false);
  });
});
