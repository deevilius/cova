import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectOverview } from '../src/commands/list.js';
import { ownStages } from '../src/project.js';
import { fitStages } from '../src/runProjects.js';
import type { ProjectInfo } from '../src/workspace.js';
import { planRun } from '../src/tui/app/screens/Run.js';
import { keys, renderApp, settle } from './appHarness.js';
import { bank, env, overview, shop, testCase } from './screenData.js';

// bank has other stages than shop: test only
const bankOverview: ProjectOverview = {
  project: bank,
  environments: [env('test')],
  browsers: ['chromium'],
  catalog: {
    tests: [{ ...testCase('web/login.spec.ts', 3), projects: ['test-chromium'] }],
    projects: ['test-chromium'],
  },
};
const overviewOf = (project: ProjectInfo) => (project.name === 'bank' ? bankOverview : overview);

const mocks = vi.hoisted(() => ({ runProjectsMonitored: vi.fn(async () => ({ runs: [], summaries: [] })) }));

vi.mock('../src/tui/app/runs.js', async (original) => ({
  ...(await original<typeof import('../src/tui/app/runs.js')>()),
  rememberedRun: () => undefined,
  lastRunLine: () => undefined,
}));
vi.mock('../src/commands/list.js', async (original) => ({
  ...(await original<typeof import('../src/commands/list.js')>()),
  projectOverview: vi.fn(async (project: ProjectInfo) => overviewOf(project)),
}));
vi.mock('../src/ui/guard.js', async (original) => ({
  ...(await original<typeof import('../src/ui/guard.js')>()),
  productionStages: vi.fn(async () => []),
}));
vi.mock('../src/project.js', async (original) => ({
  ...(await original<typeof import('../src/project.js')>()),
  loadEnvironments: vi.fn(async (root: string) => {
    if (root.includes('broken')) {
      throw new Error('no config');
    }
    return overviewOf(root.includes('bank') ? bank : shop).environments;
  }),
}));
// a screen that fails while it draws
vi.mock('../src/tui/app/screens/Log.js', () => ({
  Log: () => {
    throw new Error('Messages broke');
  },
}));
vi.mock('../src/ui/memory.js', () => ({ readMemory: () => ({}), writeMemory: vi.fn() }));
vi.mock('../src/runProjects.js', async (original) => ({
  ...(await original<typeof import('../src/runProjects.js')>()),
  runProjectsMonitored: mocks.runProjectsMonitored,
}));

describe('stages of several projects', () => {
  it('keeps the stages a project has', () => {
    const stages = overview.environments;
    expect(ownStages(stages, undefined)).toEqual({ env: undefined, none: false });
    expect(ownStages(stages, 'all')).toEqual({ env: 'all', none: false });
    expect(ownStages(stages, 'int, test')).toEqual({ env: 'int', none: false });
    expect(ownStages(stages, 'test')).toEqual({ env: undefined, none: true });
  });

  it('fits a run to each project and leaves out projects without any of the stages', async () => {
    expect(await fitStages([shop], 'test')).toEqual({ projects: [shop], skipped: [] });
    expect(await fitStages([bank, shop], 'int')).toEqual({ projects: [shop], skipped: [bank] });
    expect(await fitStages([bank, shop], 'test,int')).toEqual({
      projects: [bank, shop],
      skipped: [],
      stages: { bank: 'test', shop: 'int' },
    });
    const broken = { name: 'broken', root: '/repo/projects/broken' };
    expect(await fitStages([broken, shop], 'int')).toEqual({ projects: [broken, shop], skipped: [] });
  });
});

describe('run screen with projects of different stages', () => {
  let view: ReturnType<typeof renderApp> | undefined;
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    view?.instance.unmount();
    view = undefined;
  });

  it('plans a run of several projects with one command line per group of stages', () => {
    const plan = planRun([bankOverview, overview], { env: 'test,int', browsers: 'chromium' });
    expect(plan.skipped).toEqual([]);
    expect(plan.commands).toEqual([
      'cova run -p bank --stage test --browsers chromium',
      'cova run -p shop --stage int --browsers chromium',
    ]);
    expect(planRun([bankOverview, overview], { env: 'test' }).skipped).toEqual(['shop']);
  });

  it('runs the project of the session in its stage without asking for either', async () => {
    view = renderApp(
      { projects: [], candidates: [bank, shop] },
      { columns: 130, rows: 36, state: { scope: { project: 'bank', stage: 'test' } } },
    );
    await settle();
    await view.press('r');
    await settle(200);
    const frame = view.frame();
    expect(frame).toContain('stage test (S changes it)');
    // fields: browsers and tags only
    expect(frame).toMatch(/❯ Browsers/);
    expect(frame).not.toMatch(/│ [❯ ] (Projects|Stages) /);
    expect(frame).toContain('cova run -p bank --stage test');

    await view.press(keys.enter);
    await settle(200);
    expect(mocks.runProjectsMonitored).toHaveBeenCalledWith(
      [bank],
      { env: 'test', browsers: undefined, tags: undefined },
      expect.anything(),
      expect.any(AbortSignal),
    );
  });
});

describe('a failing screen', () => {
  it('shows its error in place, and cova keeps running', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const view = renderApp({ projects: [], candidates: [bank, shop] });
    await settle();
    await view.press('m');
    expect(view.frame()).toContain('This screen failed: Messages broke');
    expect(view.store.get().log.join('\n')).toContain('Messages broke');
    await view.press(keys.escape);
    expect(view.store.get().focus).toBe('menu');
    await view.press('r');
    expect(view.frame()).toContain('Run tests');
    expect(view.frame()).not.toContain('This screen failed');
    view.instance.unmount();
    vi.restoreAllMocks();
  });
});
