import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import type { CovaRunEvent } from '@comdirect-qa/cova-core/reporting';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { findTests } from '../src/commands/browse.js';
import type { TestCase } from '../src/commands/list.js';
import { formatResults } from '../src/commands/results.js';
import type { RunSummary } from '../src/commands/summary.js';
import {
  allFailures,
  appendLog,
  applyEvent,
  beginRun,
  countsOf,
  endRun,
  initialState,
  logLines,
} from '../src/model/dashboard.js';
import { ago, collectRuns, type RunRecord } from '../src/model/results.js';
import * as prompts from '../src/ui/terminalPrompts.js';
import { stripAnsi } from '../src/ui/theme.js';
import type { ProjectInfo } from '../src/workspace.js';

const verdict = { kind: 'unclear', reason: 'read the trace' } as const;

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
});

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
        verdict,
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
        verdict,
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

  it('says how long ago a run finished', () => {
    expect(ago(NOW - 10_000, NOW)).toBe('just now');
    expect(ago(NOW - 5 * 60_000, NOW)).toBe('5 min ago');
    expect(ago(NOW - 3 * 3_600_000, NOW)).toBe('3 h ago');
    expect(ago(NOW - 26 * 3_600_000, NOW)).toBe('1 day ago');
  });
});

describe('cova results as text', () => {
  it('shows counts, failed and flaky tests and what to run next', () => {
    const text = stripAnsi(formatResults([red, green], NOW));
    expect(text).toContain('shop · int ✘ 1 failed 8 passed · 1 flaky');
    expect(text).toContain('✘ Cart › adds a product web/cart.spec.ts:9 · int-chromium');
    expect(text).toContain('Expected 2');
    expect(text).toContain('◐ Login › logs in');
    expect(text).toContain('cova run -p shop -s int --last-failed');
    expect(text).toContain('shop · abn ✔ all passed');
    expect(text).not.toContain('cova report -p shop -s abn --playwright');
  });
});

describe('cova browse', () => {
  const tests: TestCase[] = [
    { file: 'web/cart.spec.ts', line: 9, title: 'Cart › adds a product', tags: ['@smoke'], projects: [] },
    { file: 'web/cart.spec.ts', line: 20, title: 'Cart › removes a product', tags: [], projects: [] },
    { file: 'api/login.spec.ts', line: 4, title: 'Login › token', tags: ['@smoke'], projects: [] },
  ];

  it('finds tests by every word and tag, grouped by file', () => {
    expect(findTests(tests, []).map(([file, found]) => [file, found.length])).toEqual([
      ['api/login.spec.ts', 1],
      ['web/cart.spec.ts', 2],
    ]);
    expect(
      findTests(tests, ['CART', 'remove']).flatMap(([, found]) => found.map((test) => test.line)),
    ).toEqual([20]);
    expect(findTests(tests, [], ['@smoke']).flatMap(([, found]) => found.map((test) => test.line))).toEqual([
      4, 9,
    ]);
  });
});

describe('terminal prompts', () => {
  const answers = (...lines: string[]) => {
    const input = new PassThrough();
    const output = new PassThrough();
    let written = '';
    output.on('data', (chunk: Buffer) => (written += chunk.toString()));
    prompts.usePromptStreams(input, output);
    input.end(lines.map((line) => `${line}\n`).join(''));
    return () => stripAnsi(written);
  };
  afterEach(() => prompts.usePromptStreams());

  it('selects by number and takes the initial value on Enter', async () => {
    const options = [
      { value: 'int', label: 'int' },
      { value: 'abn', label: 'abn', hint: 'acceptance' },
    ];
    const written = answers('7', '2', '');
    expect(await prompts.select({ message: 'Which stage?', options })).toBe('abn');
    expect(await prompts.select({ message: 'Again?', options, initialValue: 'abn' })).toBe('abn');
    expect(written()).toContain('2 ○ abn – acceptance');
    expect(written()).toContain('a number from 1 to 2');
    expect(written()).toContain('◇ Which stage? · abn');
  });

  it('picks several by numbers and ranges', async () => {
    expect(prompts.parseChoice('1 3', 4)).toEqual([0, 2]);
    expect(prompts.parseChoice('2-4,1', 4)).toEqual([0, 1, 2, 3]);
    expect(prompts.parseChoice('a', 2)).toEqual([0, 1]);
    expect(prompts.parseChoice('5', 4)).toBeUndefined();
    answers('', '1,2');
    const options = [{ value: 'chromium' }, { value: 'firefox' }];
    expect(await prompts.multiselect({ message: 'Browsers?', options, initialValues: [] })).toEqual([
      'chromium',
      'firefox',
    ]);
  });

  it('asks for text until it is valid and confirms with y / n', async () => {
    answers('Bad', 'shop', '', 'n', 'x', 'y');
    const validate = (value: string | undefined) => (value === 'Bad' ? 'lowercase only' : undefined);
    expect(await prompts.text({ message: 'Name?', validate })).toBe('shop');
    expect(await prompts.text({ message: 'URL?', defaultValue: 'https://shop.test/' })).toBe(
      'https://shop.test/',
    );
    expect(await prompts.confirm({ message: 'Sure?' })).toBe(false);
    expect(await prompts.confirm({ message: 'Really?', initialValue: false })).toBe(true);
  });

  it('cancels when the input ends', async () => {
    answers();
    expect(prompts.isCancel(await prompts.confirm({ message: 'Sure?' }))).toBe(true);
  });

  it('prints notes and a spinner without a terminal', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    prompts.note('line one\nline two', 'Next steps');
    expect(stripAnsi(String(log.mock.calls[0]![0]))).toBe('│ Next steps\n│ line one\n│ line two');
    log.mockRestore();
    const write = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    const spinner = prompts.spinner();
    spinner.start('Reading');
    spinner.stop('Read');
    expect(write.mock.calls.map((call) => stripAnsi(String(call[0]))).join('')).toContain('✔ Read');
    write.mockRestore();
  });
});
