import type { AppState } from './model.js';

/** The state of the app outside React, so tasks (runs, checks) can update it while they go on. */
export interface AppStore {
  get: () => AppState;
  set: (update: (state: AppState) => AppState) => void;
  subscribe: (listener: () => void) => () => void;
}

export function createAppStore(initial: AppState): AppStore {
  let state = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => state,
    set: (update) => {
      const next = update(state);
      if (next !== state) {
        state = next;
        listeners.forEach((listener) => listener());
      }
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}
