#!/usr/bin/env node
// Entry point of the `cova` command. It is checked in – unlike dist/, which only exists after `npm run build` –
// so that `npm ci` on a fresh checkout (CI, Jenkins) links `node_modules/.bin/cova`.
/* global require */
// eslint-disable-next-line @typescript-eslint/no-require-imports
require('../dist/cli.js').runCli();
