import { type ChildProcess, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Where a Chromium browser (Edge first, the bank's browser, then Chrome and Chromium) can be found. */
export function browserCandidates(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  if (platform === 'win32') {
    const roots = [env['ProgramFiles(x86)'], env.ProgramFiles, env.LOCALAPPDATA].filter(
      (root): root is string => Boolean(root),
    );
    return [
      ...roots.map((root) => path.win32.join(root, 'Microsoft', 'Edge', 'Application', 'msedge.exe')),
      ...roots.map((root) => path.win32.join(root, 'Google', 'Chrome', 'Application', 'chrome.exe')),
    ];
  }
  if (platform === 'darwin') {
    return [
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium',
    ];
  }
  const names = [
    'microsoft-edge',
    'microsoft-edge-stable',
    'google-chrome',
    'google-chrome-stable',
    'chromium',
    'chromium-browser',
  ];
  const dirs = (env.PATH ?? '').split(path.posix.delimiter).filter(Boolean);
  return names.flatMap((name) => dirs.map((dir) => path.posix.join(dir, name)));
}

/** The first installed Chromium browser that can open an app window, or `undefined`. */
export function findAppBrowser(
  platform: NodeJS.Platform = process.platform,
  env: NodeJS.ProcessEnv = process.env,
  exists: (file: string) => boolean = fs.existsSync,
): string | undefined {
  return browserCandidates(platform, env).find((candidate) => exists(candidate));
}

/** The browser profile of the app window – its own, so the window is its own process and closing it is noticed. */
export function defaultWindowProfile(home = os.homedir()): string {
  return path.join(home, '.cova', 'studio-window');
}

/** The profile of the practice mode, which can be open next to the real Studio. */
export function practiceWindowProfile(home = os.homedir()): string {
  return path.join(home, '.cova', 'practice-window');
}

/** The arguments that open `url` as an app window: no tabs, no address bar, like a desktop app. */
export function appWindowArgs(url: string, profile: string): string[] {
  return [
    `--app=${url}`,
    `--user-data-dir=${profile}`,
    '--no-first-run',
    '--no-default-browser-check',
    '--window-size=1440,900',
  ];
}

export interface AppWindowOptions {
  browser?: string;
  profile?: string;
  spawn?: typeof spawn;
}

/**
 * Opens `url` in its own app window of Edge or Chrome. `undefined` when no such browser is installed – then the
 * caller opens a normal tab instead.
 */
export function openAppWindow(url: string, options: AppWindowOptions = {}): ChildProcess | undefined {
  const browser = options.browser ?? findAppBrowser();
  if (!browser) {
    return undefined;
  }
  const profile = options.profile ?? defaultWindowProfile();
  fs.mkdirSync(profile, { recursive: true });
  const child = (options.spawn ?? spawn)(browser, appWindowArgs(url, profile), {
    stdio: 'ignore',
    windowsHide: false,
  });
  // a browser that fails to start is not fatal: the link is printed, the server keeps running
  child.on('error', () => {});
  return child;
}

/** What the server needs of the window's process: when it exits, its exit code, and a way to end it. */
export interface AppWindow {
  once(event: 'exit', listener: (code: number | null) => void): unknown;
  kill(): unknown;
  exitCode: number | null;
}

/** A window process that ends this soon handed the window to a browser that already ran with the same profile. */
export const HANDOFF_MS = 5_000;

/**
 * Calls `onClosed` when the user closes the app window. A process that ends within `handoffMs` did not own the
 * window (a second start, the browser already ran): then `onHandoff` is called and the server keeps running.
 */
export function whenWindowCloses(
  child: Pick<AppWindow, 'once'>,
  onClosed: () => void,
  onHandoff: () => void = () => {},
  { handoffMs = HANDOFF_MS, now = Date.now }: { handoffMs?: number; now?: () => number } = {},
): void {
  const started = now();
  child.once('exit', (code) => {
    if (now() - started < handoffMs && code === 0) {
      onHandoff();
    } else {
      onClosed();
    }
  });
}

/**
 * Calls `stop` for Ctrl+C (SIGINT), a closed terminal (SIGHUP), the end of the session (SIGTERM) and Ctrl+Break on
 * Windows (SIGBREAK). A second Ctrl+C ends the process at once – for a server that hangs while it closes.
 */
export function onStopSignals(
  stop: () => void,
  target: Pick<NodeJS.Process, 'on' | 'exit' | 'platform'> = process,
): void {
  let interrupted = false;
  target.on('SIGINT', () => {
    if (interrupted) {
      target.exit(130);
    }
    interrupted = true;
    stop();
  });
  for (const signal of ['SIGHUP', 'SIGTERM'] as const) {
    target.on(signal, stop);
  }
  if (target.platform === 'win32') {
    target.on('SIGBREAK', stop);
  }
}

/**
 * Keeps the server running until Ctrl+C or – with an app window – until the user closes the window, then closes
 * the server (and the window, when Ctrl+C stopped it). Resolves with exit code 0.
 */
export function serveUntilStopped(
  server: { close(): Promise<void> },
  window: AppWindow | undefined,
  log: (message: string) => void,
  onInterrupt: (stop: () => void) => void = onStopSignals,
  timing?: { handoffMs?: number; now?: () => number },
): Promise<number> {
  return new Promise((resolve) => {
    let stopping = false;
    const stop = () => {
      if (stopping) {
        return;
      }
      stopping = true;
      if (window && window.exitCode === null) {
        window.kill();
      }
      void server.close().then(() => resolve(0));
    };
    onInterrupt(stop);
    if (window) {
      whenWindowCloses(
        window,
        () => {
          if (!stopping) {
            log('The window was closed – COVA Studio stops.');
            stop();
          }
        },
        () =>
          log(
            'The window opened in a browser that already ran, so closing it does not stop COVA Studio – press Ctrl+C.',
          ),
        timing,
      );
    }
  });
}

/** Opens a window that this process does not wait for – for a COVA Studio that already runs. */
export function openDetachedWindow(url: string, options: AppWindowOptions = {}): boolean {
  const child = openAppWindow(url, options);
  child?.unref();
  return child !== undefined;
}
