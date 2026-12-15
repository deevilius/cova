import type { CovaRunEvent } from '@comdirect-qa/cova-core/reporting';
import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';

import { createStore } from '../src/tui/dashboard/index.js';
import {
  allFailures,
  appendLog,
  applyEvent,
  beginRun,
  countsOf,
  endRun,
  finish,
  initialState,
  logLines,
} from '../src/tui/dashboard/model.js';
import { bar, formatDuration, RunDashboard } from '../src/tui/dashboard/RunDashboard.js';
import { stripAnsi } from '../src/ui/theme.js';

const begin: CovaRunEvent = {
  type: 'begin',
  total: 3,
  projects: [
    { name: 'int-chromium', total: 2 },
    { name: 'int-api', total: 1 },
  ],
  workers: 2,
};

const test = (id: string, project = 'int-chromium') => ({
  id,
  title: `test ${id}`,
  location: `web/${id}.spec.ts:3`,
  project,
});

const ended = (
  id: string,
  outcome: 'passed' | 'failed' | 'flaky' | 'skipped',
  extra: Partial<Extract<CovaRunEvent, { type: 'testEnd' }>> = {},
): CovaRunEvent => ({
  type: 'testEnd',
  ...test(id, extra.project),
  retry: 0,
  status: outcome === 'failed' ? 'failed' : outcome === 'skipped' ? 'skipped' : 'passed',
  outcome,
  willRetry: false,
  duration: 100,
  ...extra,
});

const play = (...events: CovaRunEvent[]) =>
  events.reduce((state, event) => applyEvent(state, event, 1000), beginRun(initialState(), 'shop', 'int', 0));

describe('dashboard model', () => {
  it('sets up one lane per Playwright project when the run begins', () => {
    const run = play(begin).runs[0]!;
    expect(run.status).toBe('running');
    expect(run.total).toBe(3);
    expect(run.lanes.map((lane) => [lane.name, lane.total])).toEqual([
      ['int-chromium', 2],
      ['int-api', 1],
    ]);
  });

  it('tracks running tests and counts outcomes per lane', () => {
    const state = play(
      begin,
      { type: 'testBegin', ...test('a'), retry: 0 },
      { type: 'testBegin', ...test('b'), retry: 0 },
      ended('a', 'passed'),
      ended('c', 'skipped', { project: 'int-api' }),
    );
    const run = state.runs[0]!;
    expect(run.running.map((running) => running.id)).toEqual(['b']);
    expect(run.lanes[0]).toMatchObject({ passed: 1, failed: 0 });
    expect(run.lanes[1]).toMatchObject({ skipped: 1 });
    expect(countsOf(run)).toMatchObject({ done: 2, passed: 1, skipped: 1 });
  });

  it('counts a retried attempt as a retry, not as a result', () => {
    const run = play(
      begin,
      ended('a', 'failed', { willRetry: true, error: 'boom' }),
      ended('a', 'flaky', { retry: 1 }),
    ).runs[0]!;
    expect(run.retries).toBe(1);
    expect(run.failures).toEqual([]);
    expect(run.lanes[0]).toMatchObject({ flaky: 1, failed: 0 });
  });

  it('collects failures with their error across runs', () => {
    let state = play(begin, ended('a', 'failed', { error: 'Expected 2 items' }));
    state = endRun(state, 1, 5000);
    state = beginRun(state, 'shop', 'abn', 6000);
    state = applyEvent(state, begin);
    state = applyEvent(state, ended('b', 'failed'));
    expect(state.runs[0]).toMatchObject({ status: 'done', exitCode: 1, duration: 5000 });
    expect(allFailures(state).map((failure) => [failure.run, failure.title, failure.error])).toEqual([
      ['shop · int', 'test a', 'Expected 2 items'],
      ['shop · abn', 'test b', undefined],
    ]);
  });

  it('splits output into lines and completes a partial line with the next chunk', () => {
    let state = appendLog(initialState(), 'Running 3 tests\n  ok 1 web/a');
    expect(logLines(state)).toEqual(['Running 3 tests', '  ok 1 web/a']);
    state = appendLog(state, '.spec.ts\r\n');
    expect(logLines(state)).toEqual(['Running 3 tests', '  ok 1 web/a.spec.ts']);
  });

  it('formats durations and bars', () => {
    expect(formatDuration(4200)).toBe('4.2s');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(stripAnsi(bar(1, 4, false, 8))).toBe('██░░░░░░');
    expect(stripAnsi(bar(0, 0, false, 4))).toBe('░░░░');
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const lastFrame = (frames: string[]) => stripAnsi(frames.filter((frame) => frame.trim() !== '').at(-1) ?? '');

describe('RunDashboard', () => {
  it('shows lanes, running tests and failures, and the error on Enter', async () => {
    const store = createStore(
      play(
        begin,
        { type: 'testBegin', ...test('b'), retry: 0 },
        ended('a', 'failed', { error: 'Expected 2 items' }),
      ),
    );
    const { frames, stdin } = render(<RunDashboard store={store} onInterrupt={() => {}} />);
    await settle();
    let frame = lastFrame(frames);
    expect(frame).toMatch(/shop · int {2}1\/3 {2}✔ 0 {2}✘ 1/);
    expect(frame).toMatch(/int-chromium .* 1\/2/);
    expect(frame).toContain('Running (1)');
    expect(frame).toContain('web/b.spec.ts:3 test b');
    expect(frame).toContain('Failed (1)');
    expect(frame).not.toContain('Expected 2 items');

    stdin.write('\r');
    await settle();
    expect(lastFrame(frames)).toContain('Expected 2 items');

    stdin.write('l');
    await settle();
    frame = lastFrame(frames);
    expect(frame).toContain('╭');
  });

  it('stops on Ctrl+C and ends with a final frame without key hints', async () => {
    const store = createStore(play(begin, ended('a', 'passed')));
    const onInterrupt = vi.fn();
    const { frames, stdin } = render(<RunDashboard store={store} onInterrupt={onInterrupt} />);
    await settle();
    stdin.write('\u0003');
    await settle();
    expect(onInterrupt).toHaveBeenCalled();
    expect(lastFrame(frames)).toContain('Stopping …');

    store.set((state) => finish(endRun(state, 130)));
    await settle();
    const frame = lastFrame(frames);
    expect(frame).toContain('stopped');
    expect(frame).not.toContain('Ctrl+C');
  });
});
