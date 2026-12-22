import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { StudioServices } from '../src/api.js';
import { practiceLauncher } from '../src/practice/launch.js';
import { startStudioServer } from '../src/server.js';
import { cookieName } from '../src/security.js';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-launch-'));
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

/** A process in place of the practice mode; it notes its starts and its end. */
function program(code: string): string {
  const file = path.join(dir, 'program.cjs');
  fs.writeFileSync(
    file,
    `const note = (text) => require('node:fs').appendFileSync(${JSON.stringify(path.join(dir, 'notes'))}, text + '\\n');\n${code}`,
  );
  return file;
}
const notes = () => fs.readFileSync(path.join(dir, 'notes'), 'utf8').trim().split('\n');
const RUNNING = `
  note('start ' + process.argv.slice(2).join(' '));
  process.on('disconnect', () => { note('end'); process.exit(); });
  process.send({ loginUrl: 'http://127.0.0.1:1/?token=t' });`;

describe('practiceLauncher', () => {
  it('starts one practice mode for two quick clicks, and ends it with Studio', async () => {
    const launcher = practiceLauncher(dir, { open: false, window: true }, { entry: program(RUNNING) });
    const answers = await Promise.all([launcher.start(), launcher.start()]);
    expect(answers).toEqual([
      { loginUrl: 'http://127.0.0.1:1/?token=t' },
      { loginUrl: 'http://127.0.0.1:1/?token=t' },
    ]);
    await launcher.dispose();
    expect(notes()).toEqual(['start --no-open', 'end']);
  });

  it('keeps the sign-in link to itself when it opens a tab', async () => {
    const launcher = practiceLauncher(dir, { open: true, window: false }, { entry: program(RUNNING) });
    expect(await launcher.start()).toEqual({});
    await launcher.dispose();
    expect(notes()[0]).toBe('start --no-window');
  });

  it('says why it did not start', async () => {
    const start = (code: string, timeoutMs?: number) =>
      practiceLauncher(dir, { open: false, window: false }, { entry: program(code), timeoutMs }).start();
    await expect(start(`process.send({ error: 'no demo project' })`)).rejects.toThrow('no demo project');
    await expect(start('process.exit(3)')).rejects.toThrow(/exit code 3/);
    await expect(start('setInterval(() => {}, 1000)', 300)).rejects.toThrow(/did not start in time/);
  });
});

describe('the API of the practice mode', () => {
  it('starts it in the real Studio and ends it in the practice mode only', async () => {
    const calls: string[] = [];
    const post = async (practice: StudioServices['practice'], what: string) => {
      const server = await startStudioServer({ root: dir, services: { practice } as StudioServices });
      try {
        const response = await fetch(`${server.url}/api/practice/${what}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: server.url,
            Cookie: `${cookieName(server.port)}=${server.token}`,
          },
          body: '{}',
        });
        return [response.status, await response.json()];
      } finally {
        await server.close();
      }
    };
    const start = async () => ({ loginUrl: 'link' });
    const end = () => void calls.push('end');
    expect(await post({ start }, 'start')).toEqual([202, { loginUrl: 'link' }]);
    expect(await post({ end }, 'end')).toEqual([202, { ended: true }]);
    expect(calls).toEqual(['end']);
    expect((await post({ start }, 'end'))[0]).toBe(404);
    expect((await post({ end }, 'start'))[0]).toBe(404);
  });
});
