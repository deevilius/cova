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
const mocks = vi.hoisted(() => ({ writeMemory: vi.fn() }));
vi.mock('../src/ui/memory.js', () => ({ readMemory: () => ({}), writeMemory: mocks.writeMemory }));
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
    expect(frame).toMatch(/P\s+bank/);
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

  it('starts on the start screen: project, then stage, then home', async () => {
    view = renderApp(workspace, { state: { route: { id: 'start' }, scope: {} } });
    await settle();
    expect(view.frame()).toContain('Which project do you test?');
    expect(view.frame()).not.toContain('Run tests'); // no menu yet
    await view.press('sh', keys.enter);
    await settle(100);
    expect(view.frame()).toContain('Which stage of shop?');
    expect(view.frame()).toContain('prod ⚠');
    await view.press(keys.enter);
    expect(view.store.get().scope).toEqual({ project: 'shop', stage: 'int' });
    expect(view.store.get()).toMatchObject({ route: { id: 'home' }, focus: 'menu' });
    expect(view.frame()).toMatch(/P\s+shop\s+S\s+int/);
    expect(mocks.writeMemory).toHaveBeenCalledWith({ session: { project: 'shop', stage: 'int' } });
  });

  it('pre-selects the project and stage of the last session', async () => {
    view = renderApp(workspace, {
      state: { route: { id: 'start' }, scope: { project: 'shop', stage: 'prod' } },
    });
    await settle();
    await view.press(keys.enter);
    await settle(100);
    expect(view.frame()).toContain('Which stage of shop?');
    // prod is pre-selected and needs the name typed out
    await view.press(keys.enter);
    expect(view.frame()).toContain('Type prod to continue');
    await view.press('prod', keys.enter);
    expect(view.store.get().scope).toEqual({ project: 'shop', stage: 'prod' });
  });

  it('goes back with Esc: from the stage to the project', async () => {
    view = renderApp(workspace, { state: { route: { id: 'start' }, scope: {} } });
    await settle();
    await view.press(keys.enter);
    await settle(100);
    expect(view.frame()).toContain('Which stage of bank?');
    await view.press(keys.escape);
    expect(view.frame()).toContain('Which project do you test?');
    expect(view.store.get().route.id).toBe('start');
  });

  it('switches the project with P and comes back with Esc', async () => {
    view = renderApp(workspace);
    await settle();
    await view.press('m');
    await view.press(keys.escape, 'P');
    expect(view.frame()).toContain('Which project do you test?');
    await view.press(keys.escape);
    expect(view.store.get().route).toEqual({ id: 'log' });

    await view.press(keys.escape, 'P', 'sh', keys.enter);
    await settle(100);
    await view.press(keys.enter);
    expect(view.store.get().scope).toEqual({ project: 'shop', stage: 'int' });
    expect(view.store.get().route).toEqual({ id: 'home' });
  });

  it('chooses the stage of the session with S, production in red', async () => {
    view = renderApp(workspace, { state: { scope: { project: 'shop' } } });
    await settle();
    await view.press('S');
    await settle(100);
    expect(view.frame()).toContain('Stage of shop');
    expect(view.frame()).toContain('prod (production)');
    expect(view.frame()).not.toContain('default stage');
    await view.press(keys.enter);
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
      /TEST[\s\S]*AI · AUTOMATION[\s\S]*l Plan tests[\s\S]*x Explore the app[\s\S]*AI · MANUAL[\s\S]*e Check requirements[\s\S]*TOOLS[\s\S]*HELP[\s\S]*q Exit/;
    for (const rows of [40, 30]) {
      view = renderApp(workspace, { columns: 120, rows });
      await settle();
      expect(view.frame()).toMatch(titles);
      // the announced agents only while there is room for them
      expect(view.frame().includes('Write Gherkin soon')).toBe(rows === 40);
      view.instance.unmount();
    }
    view = undefined;
  });

  it('shows the big logo on the start screen when there is room', async () => {
    for (const rows of [40, 24]) {
      view = renderApp(workspace, { columns: 120, rows, state: { route: { id: 'start' }, scope: {} } });
      await settle();
      expect(view.frame().includes('/ ____// __ \\')).toBe(rows === 40);
      expect(view.frame()).toContain('Which project do you test?');
      view.instance.unmount();
    }
    view = undefined;
  });

  it('greys out announced agents and only says they are coming', async () => {
    view = renderApp(workspace, { columns: 120, rows: 40 });
    await settle();
    expect(view.frame()).toMatch(/ {4}Manual tests soon/);
    // from the top: Run, Pick, Results, Debug, five automation agents, Check requirements, Manual tests
    await view.press(...Array.from({ length: 10 }, () => keys.down), keys.enter);
    expect(view.store.get().route).toEqual({ id: 'home' });
    expect(view.frame()).toContain('Manual tests – coming soon.');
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
