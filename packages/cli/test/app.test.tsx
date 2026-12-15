import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProjectInfo, ProjectSelection } from '../src/workspace.js';
import { keys, renderApp, settle } from './appHarness.js';

vi.mock('../src/tui/app/runs.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/tui/app/runs.js')>()),
  rememberedRun: () => undefined,
  lastRunLine: () => undefined,
}));
vi.mock('../src/project.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/project.js')>()),
  loadEnvironments: vi.fn(async () => [
    { name: 'int', description: 'integration', production: false, onlyTags: [] },
    { name: 'prod', production: true, onlyTags: ['@prod-safe'] },
  ]),
}));
vi.mock('../src/tui/results/model.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/tui/results/model.js')>()),
  collectRuns: () => [],
}));

const shop: ProjectInfo = { name: 'shop', root: '/repo/projects/shop', description: 'the shop' };
const bank: ProjectInfo = { name: 'bank', root: '/repo/projects/bank' };
const workspace: ProjectSelection = { projects: [], candidates: [bank, shop] };

let view: ReturnType<typeof renderApp> | undefined;
afterEach(() => {
  view?.instance.unmount();
  view = undefined;
});

describe('cova app', () => {
  it('shows header, menu, home screen and status bar', async () => {
    view = renderApp(workspace);
    await settle();
    const frame = view.frame();
    expect(frame).toContain('COVA');
    expect(frame).toContain('all projects');
    expect(frame).toContain('v0.4.0');
    expect(frame).toMatch(/TEST/);
    expect(frame).toMatch(/r Run tests/);
    expect(frame).toMatch(/k Check setup/);
    expect(frame).toContain('COVA online. What shall we validate?');
    expect(frame).toContain('● idle');
    expect(frame).toContain('q quit');
  });

  it('opens a screen by its key and goes back to the menu with Esc', async () => {
    view = renderApp(workspace);
    await settle();
    await view.press('m');
    expect(view.store.get().route).toEqual({ id: 'log' });
    expect(view.store.get().focus).toBe('content');
    expect(view.frame()).toContain('Messages');
    expect(view.frame()).toContain('Nothing printed yet.');
    await view.press(keys.escape);
    expect(view.store.get().focus).toBe('menu');
    // the screen stays open behind the menu
    expect(view.frame()).toContain('Messages');
  });

  it('moves through the menu with the arrows and opens with Enter', async () => {
    view = renderApp(workspace);
    await settle();
    await view.press(keys.down, keys.down, keys.enter);
    expect(view.store.get().route).toEqual({ id: 'results' });
    expect(view.frame()).toContain('No results yet');
  });

  it('chooses the project of the session with P', async () => {
    view = renderApp(workspace);
    await settle();
    await view.press('P');
    expect(view.frame()).toContain('Project of this session');
    await view.press('sh', keys.enter);
    expect(view.store.get().scope.project).toBe('shop');
    expect(view.store.get().overlay).toBeUndefined();
    expect(view.frame()).toMatch(/P\s+shop/);
  });

  it('chooses the stage of the session with S, production in red', async () => {
    view = renderApp(workspace, { state: { scope: { project: 'shop' } } });
    await settle();
    await view.press('S');
    await settle(100);
    expect(view.frame()).toContain('Stage of this session');
    expect(view.frame()).toContain('prod (production)');
    await view.press(keys.down, keys.enter);
    expect(view.store.get().scope.stage).toBe('int');
  });

  it('finds a screen in the palette', async () => {
    view = renderApp(workspace);
    await settle();
    await view.press(keys.ctrlP);
    expect(view.frame()).toContain('Command palette');
    await view.press('messa', keys.enter);
    expect(view.store.get().route).toEqual({ id: 'log' });
  });

  it('keeps the section titles of the menu in a low window', async () => {
    const titles =
      /TEST[\s\S]*AI[\s\S]*l Plan tests[\s\S]*x Explore the app[\s\S]*TOOLS[\s\S]*HELP[\s\S]*q Exit/;
    for (const rows of [40, 30]) {
      view = renderApp(workspace, { columns: 120, rows });
      await settle();
      expect(view.frame()).toMatch(titles);
      view.instance.unmount();
    }
    view = undefined;
  });

  it('shows the help with ?', async () => {
    view = renderApp(workspace);
    await settle();
    await view.press('?');
    expect(view.frame()).toContain('Help');
    expect(view.frame()).toContain('one task at a time');
    await view.press(keys.escape);
    expect(view.store.get().overlay).toBeUndefined();
  });

  it('locks the menu while a task runs', async () => {
    view = renderApp(workspace, { state: { busy: 'Running tests' } });
    await settle();
    await view.press('m');
    expect(view.store.get().route).toEqual({ id: 'home' });
    expect(view.frame()).toContain('Running tests');
  });

  it('asks to enlarge a window that is too small', async () => {
    view = renderApp(workspace, { columns: 60, rows: 15 });
    await settle();
    expect(view.frame()).toContain('too small (60×15)');
  });

  it('ends with q', async () => {
    view = renderApp(workspace);
    await settle();
    await view.press('q');
    expect(view.store.get().exit).toEqual({ code: 0 });
  });
});
