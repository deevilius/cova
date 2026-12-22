import { type ChildProcess, fork } from 'node:child_process';
import path from 'node:path';

import { CliError } from '@comdirect-qa/cova-engine/output.js';

/** How the Studio that starts the practice mode shows itself: in an app window, in a tab, or not at all. */
export interface Display {
  open: boolean;
  window: boolean;
}

/** What the process of the practice mode tells the Studio that started it, once. */
export type PracticeMessage = { loginUrl: string } | { error: string };

export interface PracticeLauncher {
  /** Starts the practice mode, or opens the one that runs. `loginUrl` only when nothing was opened. */
  start(): Promise<{ loginUrl?: string }>;
  /** Ends the practice modes this Studio started. */
  dispose(): Promise<void>;
}

const START_TIMEOUT_MS = 30_000;

/**
 * Starts the practice mode from a running Studio (decision 0012) – in a process of its own, because it is a Studio with
 * its own port, data and window. It ends with its window, with "End practice", or with the Studio that started it: the
 * channel between the two closes then, also after a crash.
 */
export function practiceLauncher(
  root: string,
  { open, window }: Display,
  {
    entry = path.join(import.meta.dirname, 'process.js'),
    timeoutMs = START_TIMEOUT_MS,
  }: { entry?: string; timeoutMs?: number } = {},
): PracticeLauncher {
  const children = new Set<ChildProcess>();
  let starting: Promise<{ loginUrl?: string }> | undefined;

  const launch = async () => {
    const child = fork(entry, [...(open ? [] : ['--no-open']), ...(window ? [] : ['--no-window'])], {
      cwd: root,
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: [],
    });
    children.add(child);
    child.once('exit', () => children.delete(child));
    const message = await new Promise<PracticeMessage>((resolve) => {
      const timer = setTimeout(() => {
        child.kill();
        resolve({
          error: 'The practice mode did not start in time. Try "npx cova app --demo" in the terminal.',
        });
      }, timeoutMs);
      const settle = (answer: PracticeMessage) => {
        clearTimeout(timer);
        resolve(answer);
      };
      child.once('message', (answer) => settle(answer as PracticeMessage));
      child.once('error', (error) => settle({ error: error.message }));
      child.once('exit', (code) => settle({ error: `The practice mode ended at once (exit code ${code}).` }));
    });
    if ('error' in message) {
      throw new CliError(message.error);
    }
    return open ? {} : { loginUrl: message.loginUrl };
  };

  return {
    // two quick clicks start one
    start: () => (starting ??= launch().finally(() => (starting = undefined))),
    dispose: async () => {
      await Promise.all(
        [...children].map((child) => {
          const ended = new Promise((resolve) => child.once('exit', resolve));
          if (child.connected) {
            child.disconnect();
          }
          return ended;
        }),
      );
    },
  };
}
