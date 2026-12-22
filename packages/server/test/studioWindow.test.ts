import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  appWindowArgs,
  browserCandidates,
  defaultWindowProfile,
  findAppBrowser,
  openAppWindow,
  onStopSignals,
  serveUntilStopped,
  whenWindowCloses,
} from '../src/window.js';

describe('the app window of COVA Studio', () => {
  const temp: string[] = [];
  afterEach(() => {
    for (const dir of temp.splice(0)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('looks for Edge before Chrome on Windows, in both program folders and the user folder', () => {
    const candidates = browserCandidates('win32', {
      'ProgramFiles(x86)': 'C:\\Program Files (x86)',
      ProgramFiles: 'C:\\Program Files',
      LOCALAPPDATA: 'C:\\Users\\tester\\AppData\\Local',
    });
    expect(candidates[0]).toBe('C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe');
    expect(candidates).toContain(
      'C:\\Users\\tester\\AppData\\Local\\Google\\Chrome\\Application\\chrome.exe',
    );
    expect(candidates.findIndex((each) => each.endsWith('chrome.exe'))).toBeGreaterThan(
      candidates.findLastIndex((each) => each.endsWith('msedge.exe')),
    );
  });

  it('looks in /Applications on macOS and on the PATH on Linux', () => {
    expect(browserCandidates('darwin', {})[0]).toContain('/Applications/Microsoft Edge.app/');
    expect(browserCandidates('linux', { PATH: '/usr/bin:/snap/bin' })).toEqual(
      expect.arrayContaining(['/usr/bin/google-chrome', '/snap/bin/chromium']),
    );
    expect(browserCandidates('linux', {})).toEqual([]);
  });

  it('finds the first installed browser, or none', () => {
    const env = { PATH: '/usr/bin' };
    expect(findAppBrowser('linux', env, (file) => file === '/usr/bin/chromium')).toBe('/usr/bin/chromium');
    expect(findAppBrowser('linux', env, () => false)).toBeUndefined();
  });

  it('opens the link as an app window with its own profile', () => {
    expect(appWindowArgs('http://127.0.0.1:4310/?token=t', '/home/tester/.cova/studio-window')).toEqual(
      expect.arrayContaining([
        '--app=http://127.0.0.1:4310/?token=t',
        '--user-data-dir=/home/tester/.cova/studio-window',
        '--no-first-run',
      ]),
    );
    expect(defaultWindowProfile('/home/tester')).toBe(path.join('/home/tester', '.cova', 'studio-window'));
  });

  it('starts the browser and creates the profile folder', () => {
    const profile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cova-window-')), 'profile');
    temp.push(path.dirname(profile));
    const child = Object.assign(new EventEmitter(), { pid: 1 });
    const spawn = vi.fn(() => child);
    const opened = openAppWindow('http://127.0.0.1:1/', {
      browser: '/usr/bin/chromium',
      profile,
      spawn: spawn as never,
    });
    expect(opened).toBe(child);
    expect(fs.existsSync(profile)).toBe(true);
    expect(spawn).toHaveBeenCalledWith(
      '/usr/bin/chromium',
      appWindowArgs('http://127.0.0.1:1/', profile),
      expect.objectContaining({ stdio: 'ignore' }),
    );
    // a browser that cannot start does not crash the server
    expect(() => child.emit('error', new Error('ENOENT'))).not.toThrow();
  });

  it('stops when the user closes the window, but not when the window went to a browser that already ran', () => {
    let time = 0;
    const now = () => time;
    const closed = vi.fn();
    const handoff = vi.fn();

    const owner = new EventEmitter();
    whenWindowCloses(owner, closed, handoff, { handoffMs: 5_000, now });
    time = 60_000;
    owner.emit('exit', 0);
    expect(closed).toHaveBeenCalledTimes(1);

    time = 0;
    const second = new EventEmitter();
    whenWindowCloses(second, closed, handoff, { handoffMs: 5_000, now });
    time = 800;
    second.emit('exit', 0);
    expect(handoff).toHaveBeenCalledTimes(1);

    time = 0;
    const crashed = new EventEmitter();
    whenWindowCloses(crashed, closed, handoff, { handoffMs: 5_000, now });
    time = 800;
    crashed.emit('exit', 1);
    expect(closed).toHaveBeenCalledTimes(2);
  });

  it('stops on every signal that ends a terminal; a second Ctrl+C ends the process', () => {
    const target = Object.assign(new EventEmitter(), {
      exit: vi.fn(),
      platform: 'win32' as NodeJS.Platform,
    });
    const stop = vi.fn();
    onStopSignals(stop, target as unknown as NodeJS.Process);
    for (const signal of ['SIGHUP', 'SIGTERM', 'SIGBREAK', 'SIGINT']) {
      target.emit(signal);
    }
    expect(stop).toHaveBeenCalledTimes(4);
    expect(target.exit).not.toHaveBeenCalled();
    target.emit('SIGINT');
    expect(target.exit).toHaveBeenCalledWith(130);
  });

  describe('serveUntilStopped', () => {
    const fakeWindow = () =>
      Object.assign(new EventEmitter(), {
        exitCode: null as number | null,
        kill: vi.fn(),
      });

    it('closes the server when the window is closed', async () => {
      const close = vi.fn(async () => {});
      const log = vi.fn();
      const window = fakeWindow();
      let time = 0;
      const stopped = serveUntilStopped({ close }, window, log, () => {}, { now: () => time });
      time = 60_000;
      window.exitCode = 0;
      window.emit('exit', 0);
      await expect(stopped).resolves.toBe(0);
      expect(close).toHaveBeenCalledTimes(1);
      expect(window.kill).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(expect.stringContaining('window was closed'));
    });

    it('closes the window and the server on Ctrl+C – once', async () => {
      const close = vi.fn(async () => {});
      const log = vi.fn();
      const window = fakeWindow();
      let interrupt = () => {};
      const stopped = serveUntilStopped({ close }, window, log, (stop) => {
        interrupt = stop;
      });
      interrupt();
      interrupt();
      window.emit('exit', null, 'SIGTERM');
      await expect(stopped).resolves.toBe(0);
      expect(window.kill).toHaveBeenCalledTimes(1);
      expect(close).toHaveBeenCalledTimes(1);
      expect(log).not.toHaveBeenCalled();
    });

    it('keeps running after a hand-off and without a window until Ctrl+C', async () => {
      const close = vi.fn(async () => {});
      const log = vi.fn();
      const window = fakeWindow();
      let interrupt = () => {};
      const stopped = serveUntilStopped(
        { close },
        window,
        log,
        (stop) => {
          interrupt = stop;
        },
        { now: () => 0 },
      );
      window.exitCode = 0;
      window.emit('exit', 0);
      expect(close).not.toHaveBeenCalled();
      expect(log).toHaveBeenCalledWith(expect.stringContaining('press Ctrl+C'));
      interrupt();
      await expect(stopped).resolves.toBe(0);
      expect(window.kill).not.toHaveBeenCalled();

      let interruptTab = () => {};
      const tab = serveUntilStopped({ close }, undefined, log, (stop) => {
        interruptTab = stop;
      });
      interruptTab();
      await expect(tab).resolves.toBe(0);
    });
  });
});
