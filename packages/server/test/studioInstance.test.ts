import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { claimInstance, instanceFile } from '../src/instance.js';
import { eventLogger, logFile, MAX_LOG_BYTES, openLog } from '../src/log.js';
import { cookieName } from '../src/security.js';

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-instance-'));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A server that knows one token, like COVA Studio. */
async function listen(token: string): Promise<{ port: number; close: () => void }> {
  const server = http.createServer((request, response) => {
    const { port } = server.address() as { port: number };
    response.statusCode = request.headers.cookie === `${cookieName(port)}=${token}` ? 200 : 401;
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { port: (server.address() as { port: number }).port, close: () => server.close() };
}

const record = (value: unknown) => {
  fs.mkdirSync(path.dirname(instanceFile(root)), { recursive: true });
  fs.writeFileSync(instanceFile(root), typeof value === 'string' ? value : JSON.stringify(value));
};

describe('claimInstance', () => {
  it('finds the instance that runs, and claims the workspace again after its release', async () => {
    const server = await listen('tok');
    try {
      const first = await claimInstance(root);
      if (!('lock' in first)) {
        throw new Error('expected the lock');
      }
      first.lock.publish(server.port, 'tok');
      expect(await claimInstance(root)).toEqual({
        running: {
          url: `http://127.0.0.1:${server.port}`,
          loginUrl: `http://127.0.0.1:${server.port}/?token=tok`,
        },
      });
      first.lock.release();
      expect(fs.existsSync(instanceFile(root))).toBe(false);
      expect(await claimInstance(root)).toHaveProperty('lock');
    } finally {
      server.close();
    }
  });

  it('replaces the record of a process that is gone, of another program on the port, and a broken one', async () => {
    const other = await listen('another token');
    try {
      for (const stale of [
        { pid: 2 ** 30, port: 1, token: 'x' },
        { pid: process.pid, port: other.port, token: 'x' },
        'not json',
      ]) {
        record(stale);
        expect(await claimInstance(root)).toHaveProperty('lock');
      }
    } finally {
      other.close();
    }
  });

  it('waits for an instance that is just starting, but not for ever', async () => {
    record({ pid: process.pid });
    const started = Date.now();
    expect(await claimInstance(root, { startingMs: 60, pollMs: 10 })).toHaveProperty('lock');
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });

  it('leaves the record of another process alone when it lets go', async () => {
    const claim = await claimInstance(root);
    record({ pid: 1 });
    if ('lock' in claim) {
      claim.lock.release();
    }
    expect(fs.existsSync(instanceFile(root))).toBe(true);
  });
});

describe('the log', () => {
  it('writes lines without secrets and starts anew when it is too large', () => {
    fs.mkdirSync(path.join(root, 'target'));
    fs.writeFileSync(logFile(root), 'x'.repeat(MAX_LOG_BYTES + 1));
    const log = openLog(root, () => new Date(0));
    log('fetch https://jane:geheim@git.example.com failed');
    expect(fs.readFileSync(logFile(root), 'utf8')).toBe(
      '1970-01-01T00:00:00.000Z fetch https://***@git.example.com failed\n',
    );
    expect(fs.existsSync(`${logFile(root)}.1`)).toBe(true);
  });

  it('notes tasks and syncs when their state changes', () => {
    const lines: string[] = [];
    const event = eventLogger((line) => lines.push(line));
    const task = { id: 1, title: 'Run demo', status: 'running' };
    event('task', { task });
    event('task', { task });
    event('task', { task: { ...task, status: 'done', exitCode: 1 } });
    event('sync', { state: 'syncing' });
    event('sync', { state: 'paused', branch: 'ticket/QA-1', message: 'conflict' });
    event('sync', { state: 'paused', branch: 'ticket/QA-1', message: 'conflict' });
    event('chat', {});
    expect(lines).toEqual([
      'task running: Run demo',
      'task done: Run demo – exit code 1',
      'sync paused on ticket/QA-1 – conflict',
    ]);
  });
});
