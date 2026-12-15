import { format } from 'node:util';

/** Where console output goes while the app owns the screen. */
export interface ConsoleControl {
  /** Back to the real console, e.g. while a child process has the terminal. */
  pause(): void;
  resume(): void;
  /** Runs work and collects what it prints instead of sending it to the default sink. */
  collect<T>(work: () => Promise<T>): Promise<{ value?: T; lines: string[]; error?: unknown }>;
  /** Restores the console for good. */
  restore(): void;
}

const METHODS = ['log', 'info', 'warn', 'error', 'debug'] as const;

/**
 * Sends `console.*` to `sink` (the app's log) so that commands printing directly cannot draw over the screen.
 * Output of {@link ConsoleControl.collect} goes to the innermost collector instead.
 */
export function captureConsole(sink: (text: string) => void): ConsoleControl {
  const original = Object.fromEntries(METHODS.map((method) => [method, console[method]])) as Record<
    (typeof METHODS)[number],
    (...args: unknown[]) => void
  >;
  const collectors: string[][] = [];
  let paused = false;

  const write = (...args: unknown[]) => {
    const text = format(...args);
    const collector = collectors.at(-1);
    if (collector) {
      collector.push(...text.replace(/\r/g, '').split('\n'));
    } else {
      sink(text);
    }
  };
  const patch = () => METHODS.forEach((method) => (console[method] = write));
  const unpatch = () => METHODS.forEach((method) => (console[method] = original[method]));
  patch();

  return {
    pause() {
      paused = true;
      unpatch();
    },
    resume() {
      paused = false;
      patch();
    },
    async collect(work) {
      const lines: string[] = [];
      collectors.push(lines);
      try {
        return { value: await work(), lines };
      } catch (error) {
        return { lines, error };
      } finally {
        collectors.splice(collectors.indexOf(lines), 1);
        if (paused) {
          unpatch();
        }
      }
    },
    restore: unpatch,
  };
}

/** A console control that changes nothing (tests, or when the app does not own the screen). */
export const passThroughConsole: ConsoleControl = {
  pause() {},
  resume() {},
  async collect(work) {
    try {
      return { value: await work(), lines: [] };
    } catch (error) {
      return { lines: [], error };
    }
  },
  restore() {},
};
