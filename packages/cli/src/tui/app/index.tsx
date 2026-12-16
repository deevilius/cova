import { render } from 'ink';

import { style } from '../../ui/theme.js';
import type { ProjectSelection } from '../../workspace.js';
import { App } from './App.js';
import { captureConsole } from './console.js';
import { appendLog, initialState, LOG_LINES } from './model.js';
import { readMemory } from '../../ui/memory.js';
import { createAppStore } from './store.js';

export { LOG_LINES };

/**
 * `cova` at a terminal: the full-screen app (alternate screen, like vim or htop) with the menu, the open screen
 * and a status bar. Resolves with the exit code when it is closed.
 */
export async function startApp(selection: ProjectSelection, version: string): Promise<number> {
  const store = createAppStore(initialState(selection, undefined, readMemory().session));
  // the sidebar's last run belongs to the project of the session: known once it is chosen
  const consoleControl = captureConsole((text) => store.set((state) => appendLog(state, text)));
  const cleanups: Array<() => void> = [];
  const instance = render(
    <App store={store} version={version} consoleControl={consoleControl} cleanups={cleanups} />,
    {
      alternateScreen: true,
      exitOnCtrlC: false,
      patchConsole: false,
    },
  );
  try {
    await instance.waitUntilExit();
  } finally {
    consoleControl.restore();
    cleanups.forEach((cleanup) => cleanup());
  }
  console.log(style.dim('Bye 👋'));
  return store.get().exit?.code ?? 0;
}
