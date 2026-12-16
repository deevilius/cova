import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { changesOf } from '../src/tui/app/chat/model.js';
import { diffLines, inline, renderMarkdown } from '../src/tui/app/chat/markdown.js';
import { changeLines, transcriptLines } from '../src/tui/app/screens/Chat.js';
import { homeData } from '../src/tui/app/screens/Home.js';
import { overall } from '../src/tui/app/screens/Live.js';
import { resultBar, trendLine } from '../src/tui/app/screens/Results.js';
import { createStore } from '../src/tui/dashboard/index.js';
import { applyEvent, beginRun } from '../src/tui/dashboard/model.js';
import { type HistoryEntry, historyOf, readHistory, recordRun } from '../src/ui/history.js';
import { bar, inkColor, sparkline, stripAnsi, themedColor } from '../src/ui/theme.js';
import { keys, renderApp, settle } from './appHarness.js';
import { bank, greenRun, redRun, shop, summary } from './screenData.js';

const mocks = vi.hoisted(() => ({ runs: [] as unknown[], plans: [] as string[] }));

vi.mock('../src/tui/app/runs.js', async (original) => ({
  ...(await original<typeof import('../src/tui/app/runs.js')>()),
  rememberedRun: () => undefined,
  lastRunLine: () => undefined,
}));
vi.mock('../src/project.js', async (original) => ({
  ...(await original<typeof import('../src/project.js')>()),
  loadEnvironments: vi.fn(async () => [
    { name: 'int', production: false, onlyTags: [] },
    { name: 'prod', production: true, onlyTags: ['@prod-safe'] },
  ]),
}));
vi.mock('../src/tui/results/model.js', async (original) => ({
  ...(await original<typeof import('../src/tui/results/model.js')>()),
  collectRuns: () => mocks.runs,
}));
vi.mock('../src/commands/agent.js', async (original) => ({
  ...(await original<typeof import('../src/commands/agent.js')>()),
  findCopilot: () => undefined,
  listPlans: () => mocks.plans,
}));

const plain = (lines: string[]) => lines.map(stripAnsi);

describe('drawing helpers', () => {
  it('fills a bar part by part and draws a sparkline', () => {
    expect(
      stripAnsi(
        bar(10, 10, [
          [6, (text) => text],
          [2, (text) => text],
        ]),
      ),
    ).toBe('████████░░');
    expect(stripAnsi(bar(0, 4, []))).toBe('░░░░');
    expect(sparkline([0, 5, 10])).toBe('▁▅█');
    expect(sparkline([0, 0])).toBe('▁▁');
  });

  it('leaves Ink without colours when there are none (NO_COLOR, pipes)', () => {
    expect(inkColor('focus')).toBeUndefined();
    expect(themedColor('red')).toBeUndefined();
  });
});

describe('run history', () => {
  it('records runs per project and stage and keeps the last ones', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-history-'));
    try {
      recordRun(root, 'int', summary({ duration: 1000 }), 1);
      recordRun(root, 'int', summary({ failed: 1, duration: 3000 }), 2);
      recordRun(root, 'prod', summary(), 3);
      const history = readHistory(root);
      expect(history).toHaveLength(3);
      const project = path.basename(root);
      expect(historyOf(history, project, 'int').map((entry) => entry.duration)).toEqual([1000, 3000]);
      expect(historyOf(history, project, 'int', 1).map((entry) => entry.finished)).toEqual([2]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('draws the trend of a stage from two runs on', () => {
    const entry = (failed: number, flaky: number, duration: number): HistoryEntry => ({
      project: 'shop',
      stage: 'int',
      finished: 0,
      passed: 3,
      failed,
      flaky,
      skipped: 0,
      duration,
    });
    expect(trendLine([entry(0, 0, 1)])).toBeUndefined();
    expect(stripAnsi(trendLine([entry(0, 0, 1000), entry(1, 0, 2000), entry(0, 1, 4000)])!)).toBe(
      '███ ▃▅█ last 3 runs',
    );
    expect(stripAnsi(resultBar(greenRun, 8))).toBe('████████');
  });
});

describe('chat look', () => {
  it('renders the Markdown of the agent', () => {
    expect(
      plain(
        renderMarkdown(
          [
            '# Plan',
            '## Cart',
            '- add a **product**',
            '  1. open `/cart`',
            '> careful',
            '```ts',
            'const a = 1;',
            '```',
            '---',
            'done *now*',
          ].join('\n'),
          40,
        ),
      ),
    ).toEqual([
      'Plan',
      'Cart',
      '• add a product',
      '  1. open /cart',
      '│ careful',
      '▏ ts',
      '▏ const a = 1;',
      '─'.repeat(40),
      'done now',
    ]);
    expect(stripAnsi(inline('a*b*c 2 * 3'))).toBe('a*b*c 2 * 3');
  });

  it('diffs the lines of an edit with context', () => {
    expect(diffLines('a\nb\nc\nd\ne\nf', 'a\nb\nC\nd\ne\nf')).toEqual([
      { kind: ' ', text: '…' },
      { kind: ' ', text: 'b' },
      { kind: '-', text: 'c' },
      { kind: '+', text: 'C' },
      { kind: ' ', text: 'd' },
      { kind: ' ', text: '…' },
    ]);
    expect(diffLines('', 'new')).toEqual([{ kind: '+', text: 'new' }]);
  });

  it('finds the changes of an edit in its diff or its input', () => {
    const root = path.resolve('/repo');
    expect(
      changesOf(
        {
          toolCallId: 't',
          content: [
            { type: 'diff', path: path.join(root, 'plans', 'cart.md'), oldText: null, newText: '# Cart' },
          ],
        },
        root,
      ),
    ).toEqual([{ file: 'plans/cart.md', lines: [{ kind: '+', text: '# Cart' }] }]);
    expect(
      changesOf({ toolCallId: 't', rawInput: { path: 'spec/a.ts', old_str: 'x', new_str: 'y' } }, root),
    ).toEqual([
      {
        file: 'spec/a.ts',
        lines: [
          { kind: '-', text: 'x' },
          { kind: '+', text: 'y' },
        ],
      },
    ]);
    expect(changesOf({ toolCallId: 't', rawInput: { command: 'ls' } }, root)).toEqual([]);
    const lines = plain(
      changeLines([
        {
          file: 'a.ts',
          lines: Array.from({ length: 12 }, (_, index) => ({ kind: '+' as const, text: `${index}` })),
        },
      ]),
    );
    expect(lines[0]).toBe('a.ts  +12 -0');
    expect(lines).toHaveLength(10);
    expect(lines.at(-1)).toBe('… 4 more lines');
  });

  it('folds steps in a row into one line unless all are shown', () => {
    const step = (id: string, status: 'done' | 'failed' | 'running') => ({
      kind: 'step' as const,
      id,
      label: `step ${id}`,
      status,
    });
    const entries = [step('1', 'done'), step('2', 'failed'), step('3', 'done'), step('4', 'running')];
    const header = ` agent  ${'─'.repeat(52)}`;
    expect(plain(transcriptLines(entries, 60))).toEqual([
      header,
      '  ▸ 3 steps, 1 failed · last: step 3',
      '  … step 4',
    ]);
    expect(plain(transcriptLines(entries, 60, { allSteps: true }))).toHaveLength(5);
    expect(plain(transcriptLines(entries.slice(0, 2), 60))).toEqual([header, '  ✔ step 1', '  ✘ step 2']);
  });
});

describe('dashboards', () => {
  it('adds up the progress of all runs', () => {
    const store = createStore();
    store.set((state) => beginRun(state, 'shop', 'int'));
    store.set((state) =>
      applyEvent(state, {
        type: 'begin',
        total: 3,
        workers: 1,
        projects: [{ name: 'int-chromium', total: 3 }],
      }),
    );
    store.set((state) =>
      applyEvent(state, {
        type: 'testEnd',
        id: 'a',
        project: 'int-chromium',
        title: 'a',
        location: 'a.ts:1',
        retry: 0,
        status: 'passed',
        outcome: 'passed',
        willRetry: false,
        duration: 1,
      }),
    );
    expect(overall(store.get())).toMatchObject({ total: 3, done: 1, passed: 1, failed: 0 });
  });

  it('collects what the start screen shows', () => {
    mocks.runs = [redRun, greenRun];
    mocks.plans = ['qa/features/cart/plan.md'];
    const data = homeData([shop, bank]);
    expect(data.latest).toBe(redRun);
    expect(data.unstable).toEqual([
      { title: 'adds a product', project: 'shop', status: 'failed' },
      { title: 'logs in', project: 'shop', status: 'flaky' },
    ]);
    expect(data.plans).toHaveLength(2);
    expect(data.copilot).toBe(false);
    mocks.runs = [];
    mocks.plans = [];
  });
});

describe('frame of the app', () => {
  let view: ReturnType<typeof renderApp> | undefined;
  afterEach(() => {
    view?.instance.unmount();
    view = undefined;
  });

  it('shows the start screen as tiles and the screen title in the frame', async () => {
    mocks.runs = [redRun];
    view = renderApp({ projects: [], candidates: [bank, shop] }, { columns: 120, rows: 32 });
    await settle();
    const frame = view.frame();
    for (const text of [
      '╭─ Menu',
      '╭─ COVA',
      'Last run',
      'Unstable tests',
      'adds a product',
      'Set-up',
      'Test plans',
      ' MENU ',
    ]) {
      expect(frame).toContain(text);
    }
    await view.press('r');
    await settle(100);
    expect(view.frame()).toMatch(/╭─ Run tests · choose/);
    expect(view.frame()).toContain(' SCREEN ');
    mocks.runs = [];
  });

  it('warns in the header when the session reaches production, and narrows the menu', async () => {
    view = renderApp(
      { projects: [], candidates: [bank, shop] },
      { columns: 90, rows: 30, state: { scope: { project: 'shop', stage: 'prod' } } },
    );
    await settle(200);
    const frame = view.frame();
    expect(frame).toContain('▲ PRODUCTION: prod – tests run against real systems');
    // the narrow menu: short section titles
    expect(frame).toContain('AUTOMATION');
    expect(frame).not.toContain('AI · AUTOMATION');
    await view.press('S');
    await settle(100);
    expect(view.frame()).toContain(' DIALOG ');
    await view.press(keys.escape);
  });
});
