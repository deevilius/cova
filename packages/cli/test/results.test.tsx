import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { render } from 'ink-testing-library';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RunSummary } from '../src/commands/summary.js';
import { actionsFor, ago, buildRows, collectRuns, type RunRecord } from '../src/tui/results/model.js';
import { Results } from '../src/tui/results/Results.js';
import { stripAnsi } from '../src/ui/theme.js';
import type { ProjectInfo } from '../src/workspace.js';

const NOW = Date.UTC(2026, 11, 15, 12, 0, 0);

const summary = (overrides: Partial<RunSummary> = {}): RunSummary => ({
  passed: 8,
  failed: 0,
  flaky: 0,
  skipped: 0,
  duration: 6200,
  projects: {},
  failures: [],
  flakes: [],
  ...overrides,
});

const project = (name: string): ProjectInfo => ({ name, root: `/repo/projects/${name}` }) as ProjectInfo;

const red: RunRecord = {
  project: project('shop'),
  stage: 'int',
  finished: NOW - 5 * 60_000,
  summary: summary({
    failed: 1,
    flaky: 1,
    failures: [
      {
        title: 'Cart › adds a product',
        location: 'web/cart.spec.ts:9',
        project: 'int-chromium',
        error: 'Expected 2',
        details: 'Expected 2\nReceived 3',
        trace: '/t/trace.zip',
      },
    ],
    flakes: [
      {
        title: 'Login › logs in',
        location: 'web/login.spec.ts:8',
        project: 'int-chromium',
        error: 'Timeout',
      },
    ],
  }),
  reports: { serenity: true, playwright: true },
};
const green: RunRecord = {
  project: project('shop'),
  stage: 'abn',
  finished: NOW - 3 * 3_600_000,
  summary: summary(),
  reports: { serenity: true, playwright: false },
};

describe('results model', () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads the last run of every stage, most recent first', () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-results-'));
    const results = (stage: string, unexpected: number, time: number) => {
      fs.mkdirSync(path.join(dir!, 'target', stage), { recursive: true });
      const file = path.join(dir!, 'target', stage, 'results.json');
      fs.writeFileSync(
        file,
        JSON.stringify({ stats: { duration: 1, expected: 1, unexpected, flaky: 0, skipped: 0 }, suites: [] }),
      );
      fs.utimesSync(file, time / 1000, time / 1000);
    };
    results('int', 1, NOW - 60_000);
    results('abn', 0, NOW);
    fs.mkdirSync(path.join(dir, 'target', 'empty'));
    const runs = collectRuns([{ name: 'shop', root: dir } as ProjectInfo]);
    expect(runs.map((run) => run.stage)).toEqual(['abn', 'int']);
    expect(runs[0]!.reports).toEqual({ serenity: false, playwright: false });
  });

  it('lists every run followed by its failed and flaky tests', () => {
    expect(
      buildRows([red, green]).map((row) => (row.kind === 'run' ? row.run.stage : `  ${row.status}`)),
    ).toEqual(['int', '  failed', '  flaky', 'abn']);
  });

  it('offers only the actions that make sense for a row', () => {
    const [runRow, failedRow, flakyRow, greenRow] = buildRows([red, green]);
    expect(actionsFor(runRow).map((action) => action.key)).toEqual(['r', 's', 'p']);
    expect(actionsFor(failedRow).map((action) => action.key)).toEqual(['r', 't', 'd', 's', 'p']);
    expect(actionsFor(flakyRow).map((action) => action.key)).toEqual(['r', 'd', 's', 'p']);
    expect(actionsFor(greenRow).map((action) => action.key)).toEqual(['s']);
  });

  it('says how long ago a run finished', () => {
    expect(ago(NOW - 10_000, NOW)).toBe('just now');
    expect(ago(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(ago(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago');
    expect(ago(NOW - 26 * 3_600_000, NOW)).toBe('1 day ago');
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
const lastFrame = (frames: string[]) => stripAnsi(frames.filter((frame) => frame.trim() !== '').at(-1) ?? '');

function view() {
  const onDone = vi.fn();
  const rendered = render(<Results runs={[red, green]} now={NOW} onDone={onDone} />);
  return { ...rendered, onDone };
}

describe('Results', () => {
  it('shows the runs with counts and age, failures and flaky tests', async () => {
    const { frames } = view();
    await settle();
    const frame = lastFrame(frames);
    expect(frame).toMatch(/❯ ✘ shop · int {2}✔ 8 {2}✘ 1 {2}◐ 1 {2}10 tests · 6\.2s {2}5 min ago/);
    expect(frame).toMatch(/✘ web\/cart\.spec\.ts:9 adds a product · int-chromium/);
    expect(frame).toMatch(/◐ web\/login\.spec\.ts:8 logs in · int-chromium · flaky/);
    expect(frame).toMatch(/✔ shop · abn .* 3 h ago/);
    expect(frame).toContain('r re-run failed · s Serenity · p Playwright report · Esc back');
  });

  it('shows the error of the test under the cursor and opens its trace with t', async () => {
    const { frames, stdin, onDone } = view();
    await settle();
    stdin.write('\u001B[B');
    await settle();
    const frame = lastFrame(frames);
    expect(frame).toContain('Received 3');
    expect(frame).toContain('t trace · d debug');
    stdin.write('t');
    await settle();
    expect(onDone).toHaveBeenCalledWith({ value: { kind: 'trace', run: red, trace: '/t/trace.zip' } });
    expect(lastFrame(frames)).toContain('Results of the last runs · trace · shop · int');
  });

  it('ignores keys of actions the row does not offer and cancels with Esc', async () => {
    const { stdin, onDone, frames } = view();
    await settle();
    stdin.write('t');
    await settle();
    expect(onDone).not.toHaveBeenCalled();
    stdin.write('\u001B');
    await settle();
    expect(onDone).toHaveBeenCalledWith(undefined);
    expect(lastFrame(frames)).toContain('cancelled');
  });
});
