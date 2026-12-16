import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { RunBoard } from '../src/runProjects.js';
import { agentFields } from '../src/tui/app/screens/Agent.js';
import { keys, renderApp, settle } from './appHarness.js';
import { bank, greenRun, overview, redRun, shop } from './screenData.js';

const mocks = vi.hoisted(() => ({
  agentChatRequest: vi.fn((): never => {
    throw new Error('The agent cova-planner is not in .github/agents.');
  }),
  productionStages: vi.fn(async (): Promise<string[]> => []),
  runProjectsMonitored: vi.fn(),
  servers: [] as Array<{ kill: ReturnType<typeof vi.fn> }>,
  startReport: vi.fn(async (_root: string, options: { env?: string }, onOutput: (text: string) => void) => {
    const { EventEmitter } = await import('node:events');
    const child = Object.assign(new EventEmitter(), { kill: vi.fn() });
    mocks.servers.push(child);
    onOutput('Serving the report at http://127.0.0.1:9323\n');
    return { stage: options.env ?? 'int', child };
  }),
  showTrace: vi.fn(async () => 0),
  debug: vi.fn(async () => 0),
  writeMemory: vi.fn(),
  findCopilot: vi.fn((): string | undefined => undefined),
  runAgent: vi.fn(async () => {
    console.log('You are the cova planner.');
    console.log('Plan the user story.');
    return 0;
  }),
  runCheck: vi.fn(async () => 0),
  listPlans: vi.fn((): string[] => []),
  openInBrowser: vi.fn(),
  close: vi.fn(async () => {}),
  startDocsServer: vi.fn(async () => ({
    urlOf: (topic: string | undefined) =>
      topic === 'start' ? 'http://localhost:4173/guide/quick-start' : undefined,
    close: mocks.close,
  })),
  newSpec: vi.fn(() => {
    console.log('✔ Created spec/web/checkout.spec.ts');
    return 'spec/web/checkout.spec.ts';
  }),
}));

vi.mock('../src/tui/app/runs.js', async (original) => ({
  ...(await original<typeof import('../src/tui/app/runs.js')>()),
  rememberedRun: () => undefined,
  lastRunLine: () => undefined,
}));
vi.mock('../src/commands/list.js', async (original) => ({
  ...(await original<typeof import('../src/commands/list.js')>()),
  projectOverview: vi.fn(async () => overview),
}));
vi.mock('../src/tui/results/model.js', async (original) => ({
  ...(await original<typeof import('../src/tui/results/model.js')>()),
  collectRuns: () => [redRun, greenRun],
}));
vi.mock('../src/commands/completion.js', async (original) => ({
  ...(await original<typeof import('../src/commands/completion.js')>()),
  writeTagsCache: () => {},
  listSpecs: () => ['web/cart.spec.ts', 'web/login.spec.ts'],
}));
vi.mock('../src/ui/guard.js', async (original) => ({
  ...(await original<typeof import('../src/ui/guard.js')>()),
  productionStages: mocks.productionStages,
}));
vi.mock('../src/project.js', async (original) => ({
  ...(await original<typeof import('../src/project.js')>()),
  loadEnvironments: vi.fn(async () => overview.environments),
}));
vi.mock('../src/ui/memory.js', () => ({ readMemory: () => ({}), writeMemory: mocks.writeMemory }));
vi.mock('../src/commands/report.js', () => ({ startReport: mocks.startReport, showTrace: mocks.showTrace }));
vi.mock('../src/commands/debug.js', () => ({ debug: mocks.debug, ui: vi.fn(), codegen: vi.fn() }));
vi.mock('../src/commands/agent.js', async (original) => ({
  ...(await original<typeof import('../src/commands/agent.js')>()),
  findCopilot: mocks.findCopilot,
  runAgent: mocks.runAgent,
  listPlans: mocks.listPlans,
  agentChatRequest: mocks.agentChatRequest,
}));
vi.mock('../src/commands/check.js', async (original) => ({
  ...(await original<typeof import('../src/commands/check.js')>()),
  runCheck: mocks.runCheck,
}));
vi.mock('../src/commands/docs.js', async (original) => ({
  ...(await original<typeof import('../src/commands/docs.js')>()),
  openInBrowser: mocks.openInBrowser,
  startDocsServer: mocks.startDocsServer,
}));
vi.mock('../src/commands/newSpec.js', () => ({ newSpec: mocks.newSpec }));
vi.mock('../src/commands/doctor.js', async (original) => ({
  ...(await original<typeof import('../src/commands/doctor.js')>()),
  doctorItems: async function* () {
    yield {
      kind: 'section',
      title: 'Workstation',
      checks: [
        { status: 'ok', message: 'Node.js 24' },
        { status: 'warn', message: 'npm registry is public', hint: 'copy .npmrc.example to .npmrc' },
      ],
    };
    yield { kind: 'section', title: 'Environments', checks: [] };
    yield { kind: 'stage', name: 'int', facts: [['web', 'https://int.example.com/']] };
    yield {
      kind: 'check',
      check: { status: 'fail', message: 'INT_TOKEN not set', detail: 'headers.token', help: 'secrets' },
    };
  },
}));
vi.mock('../src/runProjects.js', async (original) => ({
  ...(await original<typeof import('../src/runProjects.js')>()),
  runProjectsMonitored: mocks.runProjectsMonitored,
}));

const workspace = { projects: [], candidates: [bank, shop] };
let view: ReturnType<typeof renderApp> | undefined;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.productionStages.mockResolvedValue([]);
  mocks.runProjectsMonitored.mockImplementation(async (_projects, _options, board: RunBoard) => {
    board.beginRun('shop', 'int');
    board.event({ type: 'begin', total: 3, projects: [{ name: 'int-chromium', total: 3 }], workers: 2 });
    board.event({
      type: 'testEnd',
      id: 'a',
      title: 'Cart › adds',
      location: 'web/cart.spec.ts:9',
      project: 'int-chromium',
      outcome: 'failed',
      willRetry: false,
      error: 'Expected 1, got 0',
    } as never);
    board.output('Running 3 tests using 2 workers\n');
    board.endRun(1);
    return { runs: [{ project: shop, stage: 'int', exitCode: 1 }], summaries: [] };
  });
});

afterEach(() => {
  view?.instance.unmount();
  view = undefined;
});

const open = async (key: string, scope: { project?: string; stage?: string } = { project: 'shop' }) => {
  view = renderApp(workspace, { columns: 120, rows: 34, state: { scope } });
  await settle();
  await view.press(key);
  await settle(150);
  return view;
};

describe('run screen', () => {
  it('previews the run with the command line and starts it in the live screen', async () => {
    const app = await open('r');
    expect(app.frame()).toContain('This run · 3 tests');
    expect(app.frame()).toContain('cova run -p shop --stage int');
    expect(app.frame()).toContain('--browsers chromium');
    expect(app.frame()).toContain('[ Start 3 tests ]');

    // only @smoke tests (the project of the session needs no field: stages, browsers, tags)
    await app.press(keys.down, keys.down, keys.space);
    expect(app.frame()).toContain('This run · 2 tests');

    await app.press(keys.enter);
    await settle(200);
    expect(mocks.runProjectsMonitored).toHaveBeenCalledWith(
      [shop],
      { env: 'int', browsers: 'chromium', tags: ['@smoke'] },
      expect.anything(),
      expect.any(AbortSignal),
    );
    expect(mocks.writeMemory).toHaveBeenCalledWith({
      projects: ['shop'],
      stage: 'int',
      browsers: 'chromium',
      tags: ['@smoke'],
    });
    expect(app.frame()).toContain('Run finished – with failures');
    expect(app.frame()).toContain('web/cart.spec.ts:9 Cart › adds');
    expect(app.frame()).toContain('Running 3 tests using 2 workers');
    expect(app.store.get().busy).toBeUndefined();
  });

  it('asks to type the name of a production stage before it starts', async () => {
    mocks.productionStages.mockResolvedValue(['prod']);
    const app = await open('r');
    await app.press(keys.enter);
    expect(app.frame()).toContain('Production');
    expect(app.frame()).toContain('Type prod to continue');
    await app.press('pro', keys.enter);
    expect(app.frame()).toContain('"pro" is not "prod"');
    await app.press(keys.escape);
    expect(mocks.runProjectsMonitored).not.toHaveBeenCalled();
    expect(app.store.get().route.id).toBe('run');
  });

  it('re-runs the failed tests and opens a report after the run', async () => {
    const app = await open('r');
    await app.press(keys.enter);
    await settle(200);
    await app.press('s');
    expect(mocks.startReport).toHaveBeenCalledWith(
      shop.root,
      { env: 'int', playwright: false },
      expect.any(Function),
    );
    // the server runs in the background: no waiting for Ctrl+C, cova stays usable
    expect(app.store.get().busy).toBeUndefined();
    expect(app.frame()).toContain('Serenity/JS report of shop · int opens in your browser');
    // a second one replaces the first
    await app.press('s');
    expect(mocks.servers.at(-2)!.kill).toHaveBeenCalled();
    expect(mocks.servers.at(-1)!.kill).not.toHaveBeenCalled();
    await app.press('r');
    await settle(200);
    expect(mocks.runProjectsMonitored).toHaveBeenLastCalledWith(
      [shop],
      expect.objectContaining({ lastFailed: true }),
      expect.anything(),
      expect.any(AbortSignal),
    );
  });
});

describe('results screen', () => {
  it('shows runs on the left, their failures on the right and the error below', async () => {
    const app = await open('o', {});
    const frame = app.frame();
    expect(frame).toContain('shop · int');
    expect(frame).toContain('bank · int');
    expect(frame).toContain('1 failed · 1 flaky');
    expect(frame).toContain('adds a product');
    expect(frame).toContain('Expected 1 item, got 0');
  });

  it('opens a trace, debugs and re-runs from a failed test', async () => {
    const app = await open('o', {});
    await app.press(keys.right);
    await app.press('t');
    expect(mocks.showTrace).toHaveBeenCalledWith(shop.root, '/repo/projects/shop/target/int/trace.zip');
    await app.press('d');
    expect(mocks.debug).toHaveBeenCalledWith(shop.root, { env: 'int', target: 'web/cart.spec.ts:9' });
    await app.press('r');
    await settle(200);
    expect(mocks.runProjectsMonitored).toHaveBeenCalledWith(
      [shop],
      { env: 'int', lastFailed: true },
      expect.anything(),
      expect.any(AbortSignal),
    );
  });

  it('shows the flaky test of a run as well', async () => {
    const app = await open('o', {});
    await app.press(keys.right, keys.down);
    expect(app.frame()).toContain('❯ ◐ logs in');
    expect(app.frame()).toContain('Timeout');
  });
});

describe('projects & tests', () => {
  it('opens projects and files as a tree and runs a single test', async () => {
    const app = await open('t');
    await settle(150);
    // the project of the session is open already
    await settle(150);
    expect(app.frame()).toContain('shop 3 tests · 2 stages · chromium, firefox');
    expect(app.frame()).toContain('stages int · prod ⚠');
    expect(app.frame()).toContain('web/cart.spec.ts (2)');
    // shop, stages, cart, login – open cart and go to its first test
    await app.press(keys.down, keys.down, keys.right, keys.down);
    expect(app.frame()).toContain('test 9 :9 @smoke');
    await app.press('r');
    await settle(200);
    expect(mocks.runProjectsMonitored).toHaveBeenCalledWith(
      [shop],
      { env: undefined, extraArgs: ['web/cart.spec.ts:9'] },
      expect.anything(),
      expect.any(AbortSignal),
    );
  });
});

describe('check setup', () => {
  it('lists the checks as they come, with the verdict and the fix on Enter', async () => {
    const app = await open('k');
    await settle(150);
    const frame = app.frame();
    expect(frame).toContain('◆ Workstation');
    expect(frame).toContain('✔ Node.js 24');
    expect(frame).toContain('▲ npm registry is public');
    expect(frame).toContain('✘ INT_TOKEN not set (headers.token)');
    expect(frame).toContain('1 problem detected.');
    expect(frame).toContain('Help: cova docs secrets');
    await app.press(keys.down, keys.enter);
    expect(app.frame()).toContain('copy .npmrc.example to .npmrc');
  });
});

describe('create', () => {
  it('checks the fields and creates a spec after confirmation', async () => {
    const app = await open('n');
    // to the name field (Create, Project, Kind, Spec name) and submit it empty
    await app.press(keys.enter);
    expect(app.frame()).toContain('▲ Required');
    await app.press('checkout', keys.enter);
    expect(app.frame()).toContain('Create web spec checkout in shop?');
    await app.press('y');
    await settle();
    expect(mocks.newSpec).toHaveBeenCalledWith(shop.root, 'web', 'checkout');
    expect(app.frame()).toContain('Created web spec checkout in shop');
    expect(app.frame()).toContain('Created spec/web/checkout.spec.ts');
  });
});

describe('pick tests', () => {
  it('filters, selects and runs exactly the chosen tests', async () => {
    const app = await open('p');
    await settle(150);
    await app.press('@smo', keys.tab, keys.enter);
    expect(app.frame()).toContain('2 tests of shop chosen');
    await app.press(keys.enter);
    await settle(200);
    expect(mocks.runProjectsMonitored).toHaveBeenCalledWith(
      [shop],
      { env: 'int', browsers: 'chromium', extraArgs: ['web/cart.spec.ts:9', 'web/login.spec.ts'] },
      expect.anything(),
      expect.any(AbortSignal),
    );
  });
});

describe('ai agents', () => {
  it('shows the prompt for Copilot Chat without Copilot CLI', async () => {
    const app = await open('l');
    expect(app.frame()).toContain('GitHub Copilot CLI not found: you get the prompt for Copilot Chat.');
    expect(app.frame()).toContain('Plan tests');
    // no project field: the agent works in the project of the session; Enter on the input starts
    expect(app.frame()).not.toMatch(/❯ Project/);
    expect(app.frame()).toMatch(/❯ Input/);
    expect(mocks.runAgent).not.toHaveBeenCalled();
    expect(app.frame()).not.toContain('Enter: next field'); // the last field starts
    await app.press(keys.enter);
    await settle();
    expect(mocks.runAgent).toHaveBeenCalledWith('planner', { project: shop, input: '' }, { print: true });
    expect(app.frame()).toContain('Prompt for Copilot Chat');
    expect(app.frame()).toContain('Plan the user story.');
    await app.press(keys.down, keys.up, keys.escape);
    expect(app.frame()).toContain('Show the prompt'); // back to the form
  });

  it('opens the chat with the agent when Copilot CLI is installed', async () => {
    mocks.findCopilot.mockReturnValue('/bin/copilot');
    const app = await open('l');
    const seen: string[] = [];
    const unsubscribe = app.store.subscribe(() => seen.push(app.store.get().route.id));
    await app.press(keys.enter);
    await settle();
    unsubscribe();
    expect(seen).toContain('chat');
    expect(mocks.agentChatRequest).toHaveBeenCalledWith('planner', { project: shop, input: '' });
    // the chat could not start (here: no agent files) – back to the form, with the reason
    expect(app.store.get().route.id).toBe('agent');
    expect(app.store.get().toast).toEqual({
      text: 'The agent cova-planner is not in .github/agents.',
      tone: 'error',
    });
    expect(mocks.runAgent).not.toHaveBeenCalled();
    mocks.findCopilot.mockReturnValue(undefined);
  });

  it('asks each agent for what it needs', () => {
    const names = (fields: ReturnType<typeof agentFields>) => fields.map((field) => field.name);
    expect(names(agentFields('analyst', [shop], shop))).toEqual(['page']);
    const page = agentFields('analyst', [shop], shop)[0]!;
    expect(page.kind === 'text' && page.validate?.('')).toBe('Required');
    expect(page.kind === 'text' && page.validate?.('12345')).toBeUndefined();
    expect(names(agentFields('healer', [bank, shop], shop))).toEqual(['project', 'spec']);
    expect(names(agentFields('generator', [shop], shop))).toEqual(['text']);
    mocks.listPlans.mockReturnValue(['plans/cart.md']);
    expect(names(agentFields('generator', [shop], shop))).toEqual(['plan']);
    const reviewer = agentFields('reviewer', [bank, shop], undefined)[0]!;
    expect(reviewer.kind === 'choice' && reviewer.options[0]).toEqual({
      value: '',
      label: 'whole repository',
    });
  });
});

describe('docs', () => {
  it('opens a topic in the browser and keeps the server until cova ends', async () => {
    const app = await open('h');
    expect(app.frame()).toContain('Quick start');
    await app.press(keys.enter);
    await settle();
    expect(mocks.openInBrowser).toHaveBeenCalledWith('http://localhost:4173/guide/quick-start');
    expect(app.frame()).toContain('Opened http://localhost:4173/guide/quick-start in your browser.');
    await app.press(keys.down, keys.enter);
    await settle();
    expect(mocks.startDocsServer).toHaveBeenCalledTimes(1);
    expect(app.frame()).toContain('No page "getting-started".');
  });
});
