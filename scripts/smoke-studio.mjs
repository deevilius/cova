#!/usr/bin/env node
/* global console, process, fetch, setTimeout, clearTimeout, URL */
// Starts COVA Studio the way people do – on Windows with start-studio.cmd, elsewhere with start-studio.sh – and checks
// that it answers, that a second start finds the first one, and that it stops. Used by CI.
//
// Usage: node scripts/smoke-studio.mjs
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const windows = process.platform === 'win32';
const record = path.join(root, 'target', '.cova', 'studio.json');

function start() {
  return windows
    ? spawn('cmd.exe', ['/d', '/c', 'start-studio.cmd', '--no-open'], { cwd: root })
    : spawn('sh', ['start-studio.sh', '--no-open'], { cwd: root });
}

/** Resolves with the output once it matches; fails after a minute or when the program ends before. */
function output(child, pattern) {
  return new Promise((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error(`No "${pattern}" within a minute:\n${text}`)), 60_000);
    const add = (chunk) => {
      text += chunk;
      if (pattern.test(text)) {
        clearTimeout(timer);
        resolve(text);
      }
    };
    child.stdout.on('data', add);
    child.stderr.on('data', add);
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Ended with ${code}:\n${text}`));
    });
  });
}

const first = start();
let pid;
try {
  const link = /http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/;
  const loginUrl = link.exec(await output(first, link))[0];
  ({ pid } = JSON.parse(readFileSync(record, 'utf8')));

  const login = await fetch(loginUrl, { redirect: 'manual' });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const session = await fetch(new URL('/api/session', loginUrl), { headers: { cookie } });
  if (session.status !== 200) {
    throw new Error(`/api/session answered ${session.status}`);
  }
  console.log(`✔ Studio answers with ${(await session.json()).projects.length} projects`);

  await output(start(), /already runs/);
  console.log('✔ A second start finds the first one');

  if (windows) {
    // Windows has no signals between processes: end it like the task manager does
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F']);
  } else {
    process.kill(pid, 'SIGTERM');
    const until = Date.now() + 10_000;
    while (existsSync(record)) {
      if (Date.now() > until) {
        throw new Error('Studio did not stop within 10 seconds.');
      }
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  console.log('✔ Studio stopped');
} catch (error) {
  console.error(`✘ ${error.message}`);
  process.exitCode = 1;
} finally {
  if (pid && process.exitCode) {
    try {
      process.kill(pid);
    } catch {
      // already gone
    }
  }
  first.kill();
}
process.exit();
