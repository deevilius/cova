import { afterEach, describe, expect, it } from 'vitest';
import { captureConsole } from '../src/tui/app/console.js';
import {
  type Field,
  filterChoices,
  pick,
  pickAll,
  validate,
  withDefaults,
} from '../src/tui/app/form/model.js';
import * as model from '../src/tui/app/model.js';
import { fuzzyScore, type PaletteItem, searchPalette } from '../src/tui/app/palette.js';
import { checkRows } from '../src/tui/app/screens/Doctor.js';
import { filesOf, nodeArgs, parentIndex, visibleNodes } from '../src/tui/app/screens/treeModel.js';
import { required } from '../src/ui/validators.js';
import { stripAnsi } from '../src/ui/theme.js';
import { bank, overview, shop } from './screenData.js';

describe('app model', () => {
  const state = () => model.initialState({ projects: [], candidates: [bank, shop] });

  it('starts on the start screen with the project of the folder or of the last session', () => {
    expect(state()).toMatchObject({ route: { id: 'start' }, scope: {}, runs: 0 });
    // inside a project folder: that project, even when another one was used last
    const inside = model.initialState({ projects: [shop], candidates: [bank, shop] }, undefined, {
      project: 'bank',
      stage: 'int',
    });
    expect(inside.scope).toEqual({ project: 'shop', stage: undefined });
    expect(model.fixedProject(inside.selection)).toBe(shop);
    // at the root: the last session, if its project still exists
    const root = { projects: [], candidates: [bank, shop] };
    expect(model.initialState(root, undefined, { project: 'bank', stage: 'int' }).scope).toEqual({
      project: 'bank',
      stage: 'int',
    });
    expect(model.initialState(root, undefined, { project: 'gone', stage: 'int' }).scope).toEqual({
      project: undefined,
      stage: undefined,
    });
    expect(model.fixedProject(root)).toBeUndefined();
    expect(model.fixedProject({ projects: [], candidates: [shop] })).toBe(shop);
  });

  it('works in the project of the session and forgets the screens of another one', () => {
    expect(model.sessionProjects(state())).toEqual([]);
    const filled = model.setScreenState(state(), 'run.values', { stages: ['int'] });
    const started = model.startSession(filled, 'shop', 'int');
    expect(started).toMatchObject({
      route: { id: 'home' },
      focus: 'menu',
      scope: { project: 'shop', stage: 'int' },
    });
    expect(model.sessionProjects(started)).toEqual([shop]);
    expect(started.screens).toEqual({});
    // the same project with another stage keeps them
    const kept = model.startSession(model.setScreenState(started, 'run.values', {}), 'shop', 'prod');
    expect(kept.screens).toEqual({ 'run.values': {} });
  });

  it('switches back to the start screen and remembers where it came from', () => {
    const open = model.navigate(model.startSession(state(), 'shop', 'int'), { id: 'results' });
    const switching = model.switchSession(open);
    expect(switching.route).toEqual({ id: 'start', back: { id: 'results' } });
    expect(model.switchSession(switching).route).toEqual({ id: 'start', back: { id: 'results' } });
    expect(model.switchSession(model.setBusy(open, 'Running tests')).route.id).toBe('results');
  });

  it('lists every project once', () => {
    const selection = { projects: [shop], candidates: [bank, shop] };
    expect(model.allProjects(model.initialState(selection)).map((project) => project.name)).toEqual([
      'shop',
      'bank',
    ]);
  });

  it('opens screens only while no task runs, apart from the live run', () => {
    const opened = model.navigate(state(), { id: 'run' });
    expect(opened).toMatchObject({ route: { id: 'run' }, focus: 'content' });

    const busy = model.setBusy(opened, 'Running tests');
    const refused = model.navigate(busy, { id: 'results' });
    expect(refused.route.id).toBe('run');
    expect(refused.toast).toEqual({
      text: 'Running tests – wait for it or stop it with Ctrl+C.',
      tone: 'warn',
    });
    expect(model.focusMenu(busy).focus).toBe('content');
    expect(model.focusMenu(opened).focus).toBe('menu');

    const live = model.startRun(busy, [shop], { env: 'int' });
    expect(live.route).toEqual({ id: 'live', run: { projects: [shop], options: { env: 'int' }, id: 1 } });
  });

  it('keeps the menu cursor in its entries', () => {
    expect(model.moveMenu(state(), -1, 5).menuCursor).toBe(4);
    expect(model.moveMenu(state(), 6, 5).menuCursor).toBe(1);
    expect(model.moveMenu(state(), 1, 0).menuCursor).toBe(0);
  });

  it('drops the stage when another project is chosen', () => {
    const scoped = model.setStage(model.setProject(state(), 'shop'), 'int');
    expect(model.setProject(scoped, 'shop').scope).toEqual({ project: 'shop', stage: 'int' });
    expect(model.setProject(scoped, 'bank').scope).toEqual({ project: 'bank', stage: undefined });
    expect(model.scopedProject(scoped)).toBe(shop);
  });

  it('keeps the newest log lines', () => {
    let logged = model.appendLog(state(), 'one\r\ntwo');
    expect(logged.log).toEqual(['one', 'two']);
    for (let line = 0; line < model.LOG_LINES; line++) {
      logged = model.appendLog(logged, `line ${line}`);
    }
    expect(logged.log).toHaveLength(model.LOG_LINES);
    expect(logged.log.at(-1)).toBe(`line ${model.LOG_LINES - 1}`);
  });

  it('opens the form of an agent and knows which agent is open', () => {
    expect(model.openAgentOf(state())).toBeUndefined();
    const filled = model.setScreenState(state(), 'agent.values', {
      agent: 'planner',
      project: 'bank',
      text: 'x',
    });
    const healer = model.openAgent(filled, 'healer', { spec: '' });
    expect(healer.route).toEqual({ id: 'agent' });
    // the project stays, what the planner was asked does not
    expect(healer.screens['agent.values']).toEqual({ project: 'bank', spec: '', agent: 'healer' });
    expect(model.openAgentOf(healer)).toBe('healer');
    const chat = model.startChat(healer, { agent: 'generator', input: 'plan.md' });
    expect(model.openAgentOf(chat)).toBe('generator');
  });
});

describe('command palette', () => {
  const items: PaletteItem[] = [
    { id: 'run', label: 'Run tests', group: 'Test', command: 'cova run' },
    { id: 'results', label: 'Results', group: 'Test', command: 'cova results' },
    { id: 'reports', label: 'Reports', group: 'Docs', command: 'cova docs reports' },
  ];

  it('scores characters in order, word starts and runs higher', () => {
    expect(fuzzyScore('xyz', 'Run tests')).toBeUndefined();
    expect(fuzzyScore('', 'Run tests')).toBe(0);
    expect(fuzzyScore('rt', 'Run tests')!).toBeGreaterThan(fuzzyScore('rt', 'Report')!);
    expect(fuzzyScore('res', 'Results')!).toBeGreaterThan(fuzzyScore('res', 'Run tests')!);
  });

  it('finds items by label, group or command, best first', () => {
    expect(searchPalette(items, '')).toBe(items);
    expect(searchPalette(items, 'res').map((item) => item.id)[0]).toBe('results');
    expect(searchPalette(items, 'docs rep').map((item) => item.id)).toEqual(['reports']);
    expect(searchPalette(items, 'qqq')).toEqual([]);
  });
});

describe('form model', () => {
  const browsers: Extract<Field, { kind: 'choice' }> = {
    kind: 'choice',
    name: 'browsers',
    label: 'Browsers',
    multiple: true,
    required: true,
    options: [{ value: 'chromium' }, { value: 'firefox' }, { value: 'webkit' }],
  };
  const stage: Extract<Field, { kind: 'choice' }> = {
    kind: 'choice',
    name: 'stage',
    label: 'Stage',
    options: [{ value: 'int' }, { value: 'prod', danger: true }],
  };
  const name: Field = { kind: 'text', name: 'name', label: 'Name', validate: required(/^\w+$/, 'letters') };
  const spec: Field = {
    kind: 'list',
    name: 'spec',
    label: 'Spec',
    options: [{ value: 'web/cart.spec.ts', hint: 'smoke' }, { value: 'web/login.spec.ts' }],
  };

  it('toggles options of a multiple choice in their order and replaces a single one', () => {
    expect(pick(browsers, ['webkit'], 'chromium')).toEqual(['chromium', 'webkit']);
    expect(pick(browsers, ['chromium', 'webkit'], 'chromium')).toEqual(['webkit']);
    expect(pick(stage, 'int', 'prod')).toBe('prod');
    expect(pickAll(browsers, ['chromium'])).toEqual(['chromium', 'firefox', 'webkit']);
    expect(pickAll(browsers, ['chromium', 'firefox', 'webkit'])).toEqual([]);
  });

  it('filters list options by every word', () => {
    expect(
      filterChoices(spec.kind === 'list' ? spec.options : [], 'web smoke').map((choice) => choice.value),
    ).toEqual(['web/cart.spec.ts']);
    expect(filterChoices(spec.kind === 'list' ? spec.options : [], '')).toHaveLength(2);
  });

  it('reports what is missing', () => {
    expect(validate([browsers, name, spec], { browsers: [], name: '' })).toEqual({
      browsers: 'Choose at least one (Space)',
      name: 'Required',
      spec: 'Choose one',
    });
    expect(
      validate([browsers, name, spec], { browsers: ['firefox'], name: 'x', spec: 'web/login.spec.ts' }),
    ).toEqual({});
  });

  it('fills defaults and drops unknown values', () => {
    expect(
      withDefaults([browsers, stage, name, spec], { browsers: ['edge', 'firefox'], stage: 'abn' }),
    ).toEqual({
      browsers: ['firefox'],
      stage: 'int',
      name: '',
      spec: 'web/cart.spec.ts',
    });
    expect(withDefaults([{ ...spec, options: [] }], { spec: 'gone' })).toEqual({});
  });
});

describe('project tree', () => {
  it('groups tests by file and shows the children of expanded nodes', () => {
    expect(filesOf(overview.catalog.tests).map(([file, tests]) => [file, tests.length])).toEqual([
      ['web/cart.spec.ts', 2],
      ['web/login.spec.ts', 1],
    ]);
    const closed = visibleNodes([bank, shop], { shop: overview }, new Set(), new Set(['bank']));
    expect(closed.map((node) => node.id)).toEqual(['p:bank', 'p:shop']);
    expect(closed[0]).toMatchObject({ loading: true });

    const nodes = visibleNodes(
      [shop],
      { shop: overview },
      new Set(['p:shop', 'f:shop:web/cart.spec.ts']),
      new Set(),
    );
    expect(nodes.map((node) => node.id)).toEqual([
      'p:shop',
      's:shop',
      'f:shop:web/cart.spec.ts',
      't:shop:web/cart.spec.ts:9',
      't:shop:web/cart.spec.ts:20',
      'f:shop:web/login.spec.ts',
    ]);
    expect(parentIndex(nodes, 4)).toBe(2);
    expect(parentIndex(nodes, 2)).toBe(0);
    expect(parentIndex(nodes, 0)).toBe(0);
    expect(nodes.map(nodeArgs)).toEqual([
      [],
      [],
      ['web/cart.spec.ts'],
      ['web/cart.spec.ts:9'],
      ['web/cart.spec.ts:20'],
      ['web/login.spec.ts'],
    ]);
  });

  it('shows an expanded project without its overview as closed', () => {
    expect(visibleNodes([shop], {}, new Set(['p:shop']), new Set())).toHaveLength(1);
  });
});

describe('doctor rows', () => {
  it('turns sections, stages and checks into rows', () => {
    const rows = checkRows([
      { kind: 'section', title: 'Workstation', checks: [{ status: 'ok', message: 'Node.js 24' }] },
      { kind: 'stage', name: 'int', description: 'integration', facts: [['URL', 'https://int.example']] },
      { kind: 'check', check: { status: 'fail', message: 'INT_TOKEN not set' } },
    ]);
    expect(
      rows.map((row) => (row.kind === 'check' ? `${row.indent} ${row.check.message}` : stripAnsi(row.text))),
    ).toEqual([
      'Workstation',
      '2 Node.js 24',
      'int · integration',
      'URL      https://int.example',
      '4 INT_TOKEN not set',
    ]);
  });
});

describe('console capture', () => {
  const original = console.log;
  afterEach(() => {
    console.log = original;
  });

  it('sends output to the log, to a collector during an action, and back to the console when paused', async () => {
    const log: string[] = [];
    const control = captureConsole((text) => log.push(text));
    console.log('hello %s', 'app');
    const collected = await control.collect(async () => {
      console.info('inside');
      return 42;
    });
    expect(collected).toEqual({ value: 42, lines: ['inside'] });
    const failed = await control.collect(async () => {
      console.warn('before');
      throw new Error('boom');
    });
    expect(failed.lines).toEqual(['before']);
    expect(failed.error).toBeInstanceOf(Error);
    expect(log).toEqual(['hello app']);

    control.pause();
    expect(console.log).toBe(original);
    control.resume();
    expect(console.log).not.toBe(original);
    control.restore();
    expect(console.log).toBe(original);
  });
});
