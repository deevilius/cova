import type { CovaRunEvent } from '@comdirect-qa/cova-core/reporting';
import { render } from 'ink';

import {
  appendLog,
  applyEvent,
  beginRun,
  type DashboardState,
  endRun,
  finish,
  initialState,
} from './model.js';
import { RunDashboard, type Store } from './RunDashboard.js';

export function createStore(state: DashboardState = initialState()): Store {
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (update) => {
      state = update(state);
      listeners.forEach((listener) => listener());
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

/** Controls the live dashboard of a `cova run` from the outside: one run per project × stage. */
export interface Dashboard {
  beginRun(project: string, stage: string): void;
  event(event: CovaRunEvent): void;
  output(chunk: string): void;
  endRun(exitCode: number): void;
  /** Called on Ctrl+C. */
  onInterrupt(handler: () => void): void;
  /** Shows the final state, ends the dashboard and leaves its last frame in the scrollback. */
  finish(): Promise<void>;
}

export function startDashboard(): Dashboard {
  const store = createStore();
  let interrupt = () => {};
  const instance = render(<RunDashboard store={store} onInterrupt={() => interrupt()} />, {
    exitOnCtrlC: false,
  });

  return {
    beginRun: (project, stage) => store.set((state) => beginRun(state, project, stage)),
    event: (event) => store.set((state) => applyEvent(state, event)),
    output: (chunk) => store.set((state) => appendLog(state, chunk)),
    endRun: (exitCode) => store.set((state) => endRun(state, exitCode)),
    onInterrupt: (handler) => {
      interrupt = handler;
    },
    finish: async () => {
      store.set(finish);
      await instance.waitUntilExit();
    },
  };
}
