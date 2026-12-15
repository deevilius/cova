import { defineEnvironment, type EnvironmentDefinition } from '@comdirect-qa/cova-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectOverview, TestCase } from '../src/commands/list.js';
import { CliError } from '../src/output.js';
import type { ResultAction, RunRecord } from '../src/tui/results/model.js';
import { CANCEL } from '../src/tui/prompts.js';
import type { ProjectInfo, ProjectSelection } from '../src/workspace.js';

/** Prompts that answer from a script: every question takes the next answer (a value or a function of the question). */
const fake = vi.hoisted(() => {
  type Question = { message: string; options?: Array<{ value: unknown; label?: string }> };
  const state = {
    answers: [] as unknown[],
    questions: [] as string[],
    output: [] as string[],
  };
  const ask = async (question: Question) => {
    state.questions.push(question.message);
    if (state.answers.length === 0) {
      throw new Error(`Unexpected question: ${question.message}`);
    }
    const next = state.answers.shift();
    return typeof next === 'function' ? (next as (q: Question) => unknown)(question) : next;
  };
  const say = (line: string) => void state.output.push(line);
  const prompts = {
    select: ask,
    multiselect: ask,
    text: ask,
    confirm: ask,
    note: (message: string, title?: string) => say(`[note ${title ?? ''}] ${message}`),
    intro: say,
    outro: say,
    log: { message: say, info: say, success: say, step: say, warn: say, error: say },
    spinner: () => ({ start: say, message: say, stop: say, error: say }),
  };
  return { state, prompts };
});

const mocks = vi.hoisted(() => ({
  projectOverview: vi.fn(),
  runProjects: vi.fn(),
  confirmProduction: vi.fn(async () => true),
  writeMemory: vi.fn(),
  readMemory: vi.fn(() => ({})),
  report: vi.fn(async (_root: string, _options: object) => 0),
  showTrace: vi.fn(async () => 0),
  debug: vi.fn(async () => 0),
  ui: vi.fn(async () => 0),
  codegen: vi.fn(async () => 0),
  doctor: vi.fn(async () => ({ problems: 0, warnings: 0 })),
  docs: vi.fn(async () => 0),
  loadEnvironments: vi.fn(),
  chooseMenuAction: vi.fn(),
  browseTests: vi.fn(),
  collectRuns: vi.fn((): RunRecord[] => []),
  showResults: vi.fn(),
  runAgent: vi.fn(async () => 0),
}));

vi.mock('../src/ui/prompts.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/ui/prompts.js')>()),
  loadPrompts: async () => fake.prompts,
}));
vi.mock('../src/commands/list.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/commands/list.js')>()),
  projectOverview: mocks.projectOverview,
  printOverview: vi.fn(),
}));
vi.mock('../src/runProjects.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/runProjects.js')>()),
  runProjects: mocks.runProjects,
}));
vi.mock('../src/ui/guard.js', () => ({
  confirmProduction: mocks.confirmProduction,
  productionStages: vi.fn(async () => []),
}));
vi.mock('../src/ui/memory.js', () => ({ readMemory: mocks.readMemory, writeMemory: mocks.writeMemory }));
vi.mock('../src/commands/completion.js', () => ({
  writeTagsCache: vi.fn(),
  listSpecs: vi.fn(() => ['spec/web/cart.spec.ts', 'spec/web/login.spec.ts']),
}));
vi.mock('../src/commands/report.js', () => ({ report: mocks.report, showTrace: mocks.showTrace }));
vi.mock('../src/commands/debug.js', () => ({ debug: mocks.debug, ui: mocks.ui, codegen: mocks.codegen }));
vi.mock('../src/commands/doctor.js', () => ({ doctor: mocks.doctor }));
vi.mock('../src/commands/docs.js', () => ({
  docs: mocks.docs,
  docTopics: { start: { title: 'Getting started' }, reports: { title: 'Reports' } },
}));
vi.mock('../src/commands/agent.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/commands/agent.js')>()),
  runAgent: mocks.runAgent,
  findCopilot: () => undefined,
}));
vi.mock('../src/project.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/project.js')>()),
  loadEnvironments: mocks.loadEnvironments,
}));
vi.mock('../src/tui/menu/index.js', () => ({ chooseMenuAction: mocks.chooseMenuAction }));
vi.mock('../src/tui/browser/index.js', async () => ({
  browseTests: mocks.browseTests,
  locationArgs: (await import('../src/tui/browser/model.js')).locationArgs,
}));
vi.mock('../src/tui/results/index.js', () => ({
  collectRuns: mocks.collectRuns,
  showResults: mocks.showResults,
  runLine: () => '✔ shop · int',
}));

const { actions, browseWizard, interactiveMenu } = await import('../src/interactive.js');

const shop: ProjectInfo = { name: 'shop', root: '/repo/projects/shop' };
const selection: ProjectSelection = { projects: [shop], candidates: [] };

const env = (
  name: string,
  extra: Partial<Parameters<typeof defineEnvironment>[0]> = {},
): EnvironmentDefinition =>
  defineEnvironment({
    name,
    baseUrl: `https://${name}.example.com/`,
    headers: {},
    timeouts: {},
    excludeTags: [],
    onlyTags: [],
    features: {},
    vars: {},
    ...extra,
  });

const test = (file: string, line: number, tags: string[] = []): TestCase => ({
  file,
  line,
  title: `Suite › test ${line}`,
  tags,
  projects: ['int-chromium', 'int-firefox', 'abn-chromium', 'abn-firefox'],
});

const overview: ProjectOverview = {
  project: shop,
  environments: [env('int'), env('abn')],
  browsers: ['chromium', 'firefox'],
  catalog: {
    tests: [test('web/cart.spec.ts', 9, ['@smoke']), test('web/login.spec.ts', 8)],
    projects: ['int-chromium', 'int-firefox', 'abn-chromium', 'abn-firefox'],
  },
};

const run = (exitCode: number) => [{ project: shop, stage: 'int', exitCode }];

function script(...answers: unknown[]) {
  fake.state.answers.push(...answers);
}

beforeEach(async () => {
  // a fresh menu session: no stage remembered from an earlier test
  mocks.chooseMenuAction.mockResolvedValueOnce('exit');
  await interactiveMenu(selection, '0.4.0');
  fake.state.answers.length = 0;
  fake.state.questions.length = 0;
  fake.state.output.length = 0;
  vi.clearAllMocks();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  mocks.projectOverview.mockResolvedValue(overview);
  mocks.runProjects.mockResolvedValue(run(0));
  mocks.loadEnvironments.mockResolvedValue([env('int'), env('abn')]);
  mocks.readMemory.mockReturnValue({});
  mocks.collectRuns.mockReturnValue([]);
});

afterEach(() => {
  vi.restoreAllMocks();
  // every scripted answer must have been asked for
  expect(fake.state.answers).toEqual([]);
});

describe('menu', () => {
  it('runs the chosen action and comes back until Exit', async () => {
    mocks.chooseMenuAction.mockResolvedValueOnce('docs').mockResolvedValueOnce('exit');
    script('start');
    await expect(interactiveMenu(selection, '0.4.0')).resolves.toBe(0);
    expect(mocks.docs).toHaveBeenCalledWith('start');
    expect(fake.state.output.at(-1)).toContain('Bye');
  });

  it('shows the session and the last run, and offers to repeat it', async () => {
    mocks.readMemory.mockReturnValue({ projects: ['shop'], stage: 'int', tags: ['@smoke'] });
    mocks.collectRuns.mockReturnValue([{} as RunRecord]);
    mocks.chooseMenuAction.mockResolvedValueOnce('repeat').mockResolvedValueOnce(undefined);
    script('menu');
    await interactiveMenu(selection, '0.4.0');

    const [sections, status] = mocks.chooseMenuAction.mock.calls[0]!;
    expect(sections[0].entries[0]).toMatchObject({
      action: 'repeat',
      hint: 'cova run -p shop --stage int --tag @smoke',
    });
    expect(status).toEqual({ project: 'shop', stage: undefined, lastRun: '✔ shop · int' });
    expect(mocks.runProjects).toHaveBeenCalledWith(
      [shop],
      { env: 'int', tags: ['@smoke'] },
      { dashboard: false },
    );
    // after the run the menu knows the stage
    expect(mocks.chooseMenuAction.mock.calls[1]![1]).toMatchObject({ project: 'shop', stage: 'int' });
  });

  it('forgets project and stage on Switch', async () => {
    mocks.chooseMenuAction.mockResolvedValueOnce('switch').mockResolvedValueOnce('exit');
    await interactiveMenu(selection, '0.4.0');
    expect(mocks.chooseMenuAction.mock.calls[1]![1]).toMatchObject({ project: undefined });
  });

  it('goes back to the menu after a cancelled question and reports errors of an action', async () => {
    mocks.chooseMenuAction
      .mockResolvedValueOnce('docs')
      .mockResolvedValueOnce('docs')
      .mockResolvedValueOnce('exit');
    script(CANCEL, 'start');
    mocks.docs.mockRejectedValueOnce(new CliError('Docs are not built.', 3));
    await expect(interactiveMenu(selection, '0.4.0')).resolves.toBe(3);
    expect(fake.state.output).toContain('Cancelled – back to the menu.');
    expect(fake.state.output).toContain('Docs are not built.');
  });
});

describe('run wizard', () => {
  it('asks for the stages, previews the run and starts it with the first browser', async () => {
    script(['int'], 'start', 'menu');
    await expect(actions.run(selection)).resolves.toBe(0);
    expect(fake.state.questions).toEqual(['Which stages?', 'Start?', expect.stringContaining('All green')]);
    expect(fake.state.output.find((line) => line.startsWith('[note This run]'))).toContain(
      'cova run -p shop --stage int --browsers chromium',
    );
    expect(mocks.runProjects).toHaveBeenCalledWith(
      [shop],
      { env: 'int', browsers: 'chromium', tags: undefined },
      { dashboard: false },
    );
    expect(mocks.writeMemory).toHaveBeenCalledWith({
      projects: ['shop'],
      stage: 'int',
      browsers: 'chromium',
      tags: undefined,
    });
  });

  it('lets you choose browsers and tags before starting', async () => {
    script(['int'], 'filter', ['chromium', 'firefox'], ['@smoke'], 'start', 'menu');
    await actions.run(selection);
    expect(mocks.runProjects).toHaveBeenCalledWith(
      [shop],
      { env: 'int', browsers: undefined, tags: ['@smoke'] },
      { dashboard: false },
    );
  });

  it('warns when nothing matches and goes back on request', async () => {
    script(['int'], 'filter', ['chromium'], ['@nothing'], 'cancel');
    await expect(actions.run(selection)).resolves.toBe(0);
    expect(fake.state.output).toContain('No test matches – choose other stages, browsers or tags.');
    expect(mocks.runProjects).not.toHaveBeenCalled();
  });

  it('re-runs failures, opens reports and asks the healer after a red run', async () => {
    mocks.runProjects.mockResolvedValueOnce(run(1)).mockResolvedValueOnce(run(1));
    script(['int'], 'start', 'rerun', 'serenity', 'playwright', 'heal', 'menu');
    await expect(actions.run(selection)).resolves.toBe(1);
    expect(mocks.runProjects.mock.calls[1]![1]).toMatchObject({ env: 'int', lastFailed: true });
    expect(mocks.report.mock.calls.map((call) => call[1])).toEqual([
      expect.objectContaining({ playwright: false }),
      expect.objectContaining({ playwright: true }),
    ]);
    expect(mocks.runAgent).toHaveBeenCalledWith('healer', { project: shop, input: '' }, { print: true });
  });

  it('runs nothing when production is not confirmed', async () => {
    mocks.confirmProduction.mockResolvedValueOnce(false);
    script(['int'], 'start');
    await expect(actions.run(selection)).resolves.toBe(0);
    expect(mocks.runProjects).not.toHaveBeenCalled();
  });

  it('asks for the projects when none is chosen', async () => {
    const api: ProjectInfo = { name: 'api', root: '/repo/projects/api' };
    script(['shop'], ['int'], 'start', 'menu');
    await actions.run({ projects: [], candidates: [shop, api] });
    expect(fake.state.questions[0]).toBe('Which projects?');
    expect(mocks.runProjects.mock.calls[0]![0]).toEqual([shop]);
  });
});

describe('test browser wizard', () => {
  it('runs the picked tests in the chosen stage and browsers', async () => {
    mocks.browseTests.mockResolvedValue([overview.catalog.tests[0]]);
    script(['abn'], ['firefox'], 'menu');
    await browseWizard(selection);
    expect(mocks.runProjects).toHaveBeenCalledWith(
      [shop],
      { env: 'abn', browsers: 'firefox', extraArgs: ['web/cart.spec.ts'] },
      { dashboard: false },
    );
  });

  it('takes stage, browsers and plain output from the command line', async () => {
    mocks.browseTests.mockResolvedValue(overview.catalog.tests);
    script('menu');
    await browseWizard(selection, { stage: 'int', browsers: 'chromium,firefox', plain: true });
    expect(mocks.runProjects).toHaveBeenCalledWith(
      [shop],
      { env: 'int', browsers: undefined, extraArgs: [] },
      { dashboard: false },
    );
  });

  it('goes back when the browser is left, and warns about a project without tests', async () => {
    mocks.browseTests.mockResolvedValue(undefined);
    await expect(browseWizard(selection)).rejects.toThrow('Cancelled.');

    mocks.projectOverview.mockResolvedValue({ ...overview, catalog: { tests: [], projects: [] } });
    await expect(browseWizard(selection)).resolves.toBe(0);
    expect(fake.state.output).toContain('No tests found in shop.');
  });
});

describe('results wizard', () => {
  const record = { project: shop, stage: 'int' } as RunRecord;
  const failure = { title: 't', location: 'web/cart.spec.ts:9', project: 'int-chromium', error: '' };

  it('says so when there are no results yet', async () => {
    await expect(actions.report(selection)).resolves.toBe(0);
    expect(fake.state.output[0]).toContain('No results yet');
  });

  it.each<[string, ResultAction, () => void]>([
    [
      're-runs the failures',
      { kind: 'rerun', run: record },
      () => expect(mocks.runProjects.mock.calls[0]![1]).toEqual({ env: 'int', lastFailed: true }),
    ],
    [
      'opens the Serenity/JS report',
      { kind: 'serenity', run: record },
      () => expect(mocks.report).toHaveBeenCalledWith(shop.root, { env: 'int' }),
    ],
    [
      'opens the Playwright report',
      { kind: 'playwright', run: record },
      () => expect(mocks.report).toHaveBeenCalledWith(shop.root, { env: 'int', playwright: true }),
    ],
    [
      'opens a trace',
      { kind: 'trace', run: record, trace: '/t.zip' },
      () => expect(mocks.showTrace).toHaveBeenCalledWith(shop.root, '/t.zip'),
    ],
    [
      'debugs a test',
      { kind: 'debug', run: record, test: failure },
      () => expect(mocks.debug).toHaveBeenCalledWith(shop.root, { env: 'int', target: 'web/cart.spec.ts:9' }),
    ],
  ])('%s', async (_name, action, check) => {
    mocks.collectRuns.mockReturnValue([record]);
    mocks.showResults.mockResolvedValue(action);
    if (action.kind === 'rerun') {
      script('menu');
    }
    await actions.report(selection);
    check();
  });

  it('goes back when the view is left', async () => {
    mocks.collectRuns.mockReturnValue([record]);
    mocks.showResults.mockResolvedValue(undefined);
    await expect(actions.report(selection)).rejects.toThrow('Cancelled.');
  });
});

describe('other wizards', () => {
  it('debugs a chosen spec on a chosen stage', async () => {
    script('abn', 'spec/web/login.spec.ts');
    await actions.debug(selection);
    expect(mocks.debug).toHaveBeenCalledWith(shop.root, { env: 'abn', target: 'spec/web/login.spec.ts' });
  });

  it('opens UI mode and records on the only stage without asking for it', async () => {
    mocks.loadEnvironments.mockResolvedValue([env('local')]);
    await actions.ui(selection);
    expect(mocks.ui).toHaveBeenCalledWith(shop.root, { env: 'local' });
    script('/inventory.html');
    await actions.record(selection);
    expect(mocks.codegen).toHaveBeenCalledWith(shop.root, { env: 'local', path: '/inventory.html' });
  });

  it('lists the projects and checks the setup', async () => {
    await expect(actions.list(selection)).resolves.toBe(0);
    expect(mocks.projectOverview.mock.calls[0]![0]).toEqual(shop);
    mocks.doctor.mockResolvedValueOnce({ problems: 2, warnings: 0 });
    await expect(actions.doctor(selection)).resolves.toBe(1);
    expect(mocks.doctor).toHaveBeenCalledWith(shop.root, undefined, { setup: true });
  });

  it('asks before running anything on production', async () => {
    mocks.loadEnvironments.mockResolvedValue([env('local')]);
    mocks.confirmProduction.mockResolvedValueOnce(false);
    await expect(actions.ui(selection)).resolves.toBe(0);
    expect(mocks.ui).not.toHaveBeenCalled();
  });
});
