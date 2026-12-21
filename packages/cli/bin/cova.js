#!/usr/bin/env node
// Entry point of the `cova` command. It is checked in – unlike dist/, which only exists after `npm run build` –
// so that `npm ci` on a fresh checkout (CI, Jenkins) links `node_modules/.bin/cova`.
// In a git checkout it first brings main up to date (self-update.js) and then rebuilds dist/ when the sources
// changed (after a pull, merge or branch switch).
import { existsSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { ensureBuild } from './ensure-build.js';
import { selfUpdate } from './self-update.js';

const cliRoot = join(dirname(realpathSync(fileURLToPath(import.meta.url))), '..');
try {
  selfUpdate(cliRoot);
} catch {
  // an update check must never keep cova from starting
}
if (ensureBuild(cliRoot) === 'failed' && !existsSync(join(cliRoot, 'dist', 'cli.js'))) process.exit(1);

const { runCli } = await import('../dist/cli.js');
await runCli();
