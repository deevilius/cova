import { type ChildProcess, spawn } from 'node:child_process';
import path from 'node:path';

import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

const root = path.resolve(import.meta.dirname, '..', '..', '..');

/** Starts `cova app --demo` – or the real Studio – and waits for the sign-in link it prints. */
export function startStudio(demo = true): Promise<{ process: ChildProcess; loginUrl: string }> {
  const child = spawn(
    process.execPath,
    [path.join(root, 'packages', 'cli', 'bin', 'cova.js'), 'app', ...(demo ? ['--demo'] : []), '--no-open'],
    { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] },
  );
  return new Promise((resolve, reject) => {
    let output = '';
    const read = (chunk: Buffer) => {
      output += chunk.toString();
      if (output.includes('already runs')) {
        reject(new Error('A Studio already runs here – stop it first.'));
        return;
      }
      const loginUrl = /http:\/\/127\.0\.0\.1:\d+\/\?token=[\w-]+/.exec(output)?.[0];
      if (loginUrl) {
        resolve({ process: child, loginUrl });
      }
    };
    child.stdout.on('data', read);
    child.stderr.on('data', read);
    child.once('exit', (code) => reject(new Error(`cova app ended (${code}):\n${output}`)));
  });
}

/** Every test gets its own Studio with a fresh practice workspace, and is signed in. */
export const test = base.extend<{ studio: string; signedIn: void }>({
  studio: async ({}, use) => {
    const { process: child, loginUrl } = await startStudio();
    await use(loginUrl);
    if (child.exitCode !== null) {
      throw new Error('Studio stopped during the test.');
    }
    const stopped = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await stopped;
  },
  signedIn: [
    async ({ page, studio }, use) => {
      await page.goto(studio);
      await use();
    },
    { auto: true },
  ],
  baseURL: async ({ studio }, use) => use(new URL(studio).origin),
});
