import { type Key, useInput } from 'ink';
import { createContext, useCallback, useContext, useEffect, useSyncExternalStore } from 'react';

import type { ProjectOverview } from '../../commands/list.js';
import type { RunOptions } from '../../commands/run.js';
import type { ProjectInfo } from '../../workspace.js';
import * as model from './model.js';
import type { AppState, ConfirmRequest, Route, Toast } from './model.js';
import type { AppStore } from './store.js';

/** What screens can do with the app: navigate, run tasks, hand over the terminal, ask for confirmation. */
export interface AppApi {
  store: AppStore;
  version: string;
  navigate(route: Route): void;
  /** Opens the live run screen for these projects and options. */
  startRun(projects: ProjectInfo[], options: RunOptions): void;
  focusMenu(): void;
  toast(text: string, tone?: Toast['tone']): void;
  /** Asks in a dialog; resolves with the answer (false when it is closed with Esc). */
  confirm(request: Omit<ConfirmRequest, 'resolve'>): Promise<boolean>;
  /**
   * Runs work that locks the menu until it is done (one task at a time). Ctrl+C aborts the signal. Errors end up
   * in a toast and the log; the result is then `undefined`.
   */
  task<T>(
    label: string,
    work: (signal: AbortSignal) => Promise<T>,
    options?: {
      /** Ctrl+C calls this instead of aborting the signal – e.g. a chat stops the agent's step first. */
      onInterrupt?: () => void;
    },
  ): Promise<T | undefined>;
  /** Stops the running task (Ctrl+C). */
  interrupt(): void;
  /**
   * Hands the terminal to work that needs it (Playwright Inspector, UI mode, Copilot CLI, a report server) and
   * comes back once it is done and a key was pressed.
   */
  terminal<T>(label: string, work: () => Promise<T>): Promise<T | undefined>;
  /** Runs work and returns what it printed instead of showing it in the log. */
  capture<T>(work: () => Promise<T>): Promise<{ value?: T; lines: string[]; error?: string }>;
  /** Asks before anything runs against production stages; true when nothing is production or the person agreed. */
  guardProduction(projects: ProjectInfo[], stage: string | undefined): Promise<boolean>;
  /** The test list of a project, read once per session. */
  overview(project: ProjectInfo, options?: { refresh?: boolean }): Promise<ProjectOverview>;
  /** Called when the app ends (e.g. to stop the docs server). */
  onExit(cleanup: () => void): void;
  exit(code?: number): void;
}

export interface ContentSize {
  width: number;
  height: number;
}

export const AppContext = createContext<{ api: AppApi; size: ContentSize } | undefined>(undefined);

function useAppContext() {
  const context = useContext(AppContext);
  if (!context) {
    throw new Error('Screens of the cova app must be rendered inside <App>.');
  }
  return context;
}

export const useApi = (): AppApi => useAppContext().api;

/** Width and height (lines) of the content area. */
export const useContentSize = (): ContentSize => useAppContext().size;

/** A slice of the app state; re-renders when it changes. */
export function useAppState<T>(select: (state: AppState) => T): T {
  const { store } = useApi();
  return useSyncExternalStore(store.subscribe, () => select(store.get()));
}

/** State of a screen that is kept while the app runs, e.g. form values or a cursor. */
export function useScreenState<T>(
  key: string,
  initial: T | (() => T),
): [T, (value: T | ((current: T) => T)) => void] {
  const { store } = useApi();
  const stored = useAppState((state) => state.screens[key]) as T | undefined;
  const value =
    stored === undefined ? (typeof initial === 'function' ? (initial as () => T)() : initial) : stored;
  const set = useCallback(
    (next: T | ((current: T) => T)) =>
      store.set((state) => {
        const current = (state.screens[key] as T | undefined) ?? value;
        const updated = typeof next === 'function' ? (next as (current: T) => T)(current) : next;
        return model.setScreenState(state, key, updated);
      }),
    // `value` only seeds the first update
    [store, key],
  );
  return [value, set];
}

/** Key hints of a screen for the status bar, e.g. `↑↓ move · Enter run`. */
export function useHints(hints: string): void {
  const { store } = useApi();
  useEffect(() => {
    store.set((state) => model.setHints(state, hints));
  }, [store, hints]);
  useEffect(() => () => store.set((state) => model.setHints(state, undefined)), [store]);
}

/** Whether the content area has the keyboard (not the menu, no dialog open). */
export function useContentFocus(): boolean {
  return useAppState((state) => state.focus === 'content' && !state.overlay);
}

/**
 * Keys of a screen, only while the content area has the focus. The handler returns true when it used the key; an
 * unused Esc goes back to the menu.
 */
export function useScreenInput(
  handler: (input: string, key: Key) => boolean | void,
  { active = true }: { active?: boolean } = {},
): void {
  const api = useApi();
  const focused = useContentFocus();
  useInput(
    (input, key) => {
      if (key.ctrl && (input === 'c' || input === 'p')) {
        return; // the app handles these
      }
      const used = handler(input, key);
      if (!used && key.escape) {
        api.focusMenu();
      }
    },
    { isActive: focused && active },
  );
}
