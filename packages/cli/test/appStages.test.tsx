import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectOverview } from '../src/commands/list.js';
import { ownStages } from '../src/project.js';
import { fitStages } from '../src/runProjects.js';
import type { ProjectInfo } from '../src/workspace.js';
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

  it('runs every project in its own stages and says which ones are left out', async () => {
    view = renderApp({ projects: [], candidates: [bank, shop] }, { columns: 130, rows: 36 });
    await settle();
    await view.press('r');
    // all projects, then the first stage (test, only bank has it)
    await view.press('a');
    await settle(200);
    expect(view.frame()).toContain('shop left out – none of these stages');

    // int as well: each project gets its own stage, one command line each
    await view.press(keys.down);
    expect(view.frame()).toContain('only bank');
    await view.press(keys.right, keys.space);
    await settle(100);
    expect(view.frame()).not.toContain('left out');
    expect(view.frame()).toContain('cova run -p bank --stage test');
    expect(view.frame()).toContain('cova run -p shop --stage int');

    await view.press(keys.enter);
    await settle(200);
    expect(mocks.runProjectsMonitored).toHaveBeenCalledWith(
      [bank, shop],
      { env: 'test,int', browsers: 'chromium', tags: undefined },
      expect.anything(),
      expect.any(AbortSignal),
      { bank: 'test', shop: 'int' },
    );
    // a run of several projects does not change the stage of the session
    expect(view.store.get().scope.stage).toBeUndefined();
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
