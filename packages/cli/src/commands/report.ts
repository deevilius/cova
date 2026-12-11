import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { CliError } from '../output';
import { reportDirectories, resolvePlaywrightCli } from './run';

/** `voight report` – serves the Serenity/JS HTML report (or the Playwright report with --playwright). */
export function report(root: string, { playwright = false } = {}): Promise<number> {
  const directory = path.join(root, playwright ? reportDirectories.playwright : reportDirectories.serenity);
  if (!fs.existsSync(directory)) {
    throw new CliError(`No report found in ${directory}. Run "voight run" first.`);
  }

  const [command, args] = playwright
    ? [resolvePlaywrightCli(root), ['show-report', directory]]
    : [resolveHtmlReporterCli(root), ['serve', '--dir', directory, '--host', '127.0.0.1', '--open']];

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [command, ...args], { cwd: root, stdio: 'inherit' });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 0));
  });
}

function resolveHtmlReporterCli(root: string): string {
  try {
    const manifest = require.resolve('@serenity-js/html-reporter/package.json', { paths: [root] });
    return path.join(path.dirname(manifest), 'bin', 'html-reporter.mjs');
  } catch {
    throw new CliError(`@serenity-js/html-reporter is not installed in ${root}. Run "npm install" first.`);
  }
}
