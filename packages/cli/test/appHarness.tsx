import { format } from 'node:util';
import { EventEmitter } from 'node:events';

import { render } from 'ink';

import { App } from '../src/tui/app/App.js';
import type { ConsoleControl } from '../src/tui/app/console.js';
import { type AppState, initialState } from '../src/tui/app/model.js';
import { type AppStore, createAppStore } from '../src/tui/app/store.js';
import { stripAnsi } from '../src/ui/theme.js';
import type { ProjectSelection } from '../src/workspace.js';

/** A terminal of a given size for the app: frames written, keys typed. */
class Terminal extends EventEmitter {
  isTTY = true;
  frames: string[] = [];
  constructor(
    public columns: number,
    public rows: number,
  ) {
    super();
  }
  write = (frame: string, done?: () => void) => {
    this.frames.push(frame);
    done?.();
    return true;
  };
  resize(columns: number, rows: number) {
    this.columns = columns;
    this.rows = rows;
    this.emit('resize');
  }
}

class Keyboard extends EventEmitter {
  isTTY = true;
  private queue: string[] = [];
  write(data: string) {
    this.queue.push(data);
    this.emit('readable');
  }
  read() {
    return this.queue.shift() ?? null;
  }
  setEncoding() {}
  setRawMode() {}
  ref() {}
  unref() {}
  resume() {}
  pause() {}
}

export const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms));

export const keys = {
  up: '\u001B[A',
  down: '\u001B[B',
  right: '\u001B[C',
  left: '\u001B[D',
  enter: '\r',
  escape: '\u001B',
  tab: '\t',
  space: ' ',
  ctrlC: '\u0003',
  ctrlP: '\u0010',
};

/** Renders the app in a terminal of the given size; `frame()` is the screen as plain text. */
/** Leaves the console alone, but collects what actions print (like the real app does). */
const collectingConsole: ConsoleControl = {
  pause() {},
  resume() {},
  async collect(work) {
    const lines: string[] = [];
    const original = console.log;
    console.log = (...args: unknown[]) => lines.push(...format(...args).split('\n'));
    try {
      return { value: await work(), lines };
    } catch (error) {
      return { lines, error };
    } finally {
      console.log = original;
    }
  },
  restore() {},
};

export function renderApp(
  selection: ProjectSelection,
  { columns = 110, rows = 32, state }: { columns?: number; rows?: number; state?: Partial<AppState> } = {},
) {
  // most tests start in a session on the home screen – the first project; `state` changes that
  const first = [...selection.projects, ...selection.candidates][0];
  const session: Partial<AppState> = { route: { id: 'home' }, scope: { project: first?.name } };
  const store: AppStore = createAppStore({ ...initialState(selection), ...session, ...state });
  const stdout = new Terminal(columns, rows);
  const stdin = new Keyboard();
  // cova waits for a key after a child process only on a real terminal
  Object.defineProperty(process.stdin, 'isTTY', { value: false, configurable: true });
  const instance = render(<App store={store} version="0.4.0" consoleControl={collectingConsole} />, {
    stdout: stdout as unknown as NodeJS.WriteStream,
    stdin: stdin as unknown as NodeJS.ReadStream,
    stderr: new Terminal(columns, rows) as unknown as NodeJS.WriteStream,
    debug: true,
    interactive: true,
    exitOnCtrlC: false,
    patchConsole: false,
  });
  return {
    store,
    stdout,
    instance,
    frame: () => stripAnsi(stdout.frames.filter((frame) => frame.trim() !== '').at(-1) ?? ''),
    async press(...sequence: string[]) {
      for (const key of sequence) {
        stdin.write(key);
        await settle(30);
      }
      await settle();
    },
  };
}
