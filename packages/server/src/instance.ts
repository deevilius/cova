import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

import { cookieName } from './security.js';

/** What a running COVA Studio leaves in the workspace, so that a second start finds it. */
export interface InstanceRecord {
  pid: number;
  /** Missing while the server still starts. */
  port?: number;
  /** Signs the browser in; the file is readable by the user only and ignored by Git (`target/`). */
  token?: string;
}

/** The lock of this process: `publish` completes it once the server listens, `release` removes it. */
export interface InstanceLock {
  publish(port: number, token: string): void;
  release(): void;
}

export type Claim = { lock: InstanceLock } | { running: { url: string; loginUrl: string } };

export function instanceFile(root: string): string {
  return path.join(root, 'target', '.cova', 'studio.json');
}

/** Whether a process with this id exists. */
export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: it exists, but belongs to somebody else
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Whether COVA Studio answers on the port and knows the token – another program could have taken the port. */
export function answers(port: number, token: string, timeoutMs = 2_000): Promise<boolean> {
  return new Promise((resolve) => {
    const request = http.get(
      {
        host: '127.0.0.1',
        port,
        path: '/api/session',
        headers: { cookie: `${cookieName(port)}=${token}` },
        timeout: timeoutMs,
      },
      (response) => {
        response.resume();
        resolve(response.statusCode === 200);
      },
    );
    request.on('timeout', () => request.destroy());
    request.on('error', () => resolve(false));
  });
}

function read(file: string): InstanceRecord | undefined {
  try {
    const record = JSON.parse(fs.readFileSync(file, 'utf8')) as InstanceRecord;
    return typeof record.pid === 'number' ? record : undefined;
  } catch {
    return undefined;
  }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * One COVA Studio per workspace: two would run Git in the same clone and write into the same `target/` folder.
 * Claims the workspace, or returns the address of the instance that already runs there. The record of a process that
 * is gone – or whose id now belongs to another program – is replaced.
 */
export async function claimInstance(
  root: string,
  { startingMs = 10_000, pollMs = 200 }: { startingMs?: number; pollMs?: number } = {},
): Promise<Claim> {
  const file = instanceFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const own: InstanceRecord = { pid: process.pid };
  const deadline = Date.now() + startingMs;
  for (;;) {
    try {
      fs.writeFileSync(file, JSON.stringify(own), { flag: 'wx', mode: 0o600 });
      return { lock: lockOn(file, own) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {
        throw error;
      }
    }
    const other = read(file);
    if (other && isAlive(other.pid)) {
      if (other.port !== undefined && other.token !== undefined) {
        if (await answers(other.port, other.token)) {
          const url = `http://127.0.0.1:${other.port}`;
          return { running: { url, loginUrl: `${url}/?token=${other.token}` } };
        }
      } else if (Date.now() < deadline) {
        await sleep(pollMs); // it is just starting
        continue;
      }
    }
    fs.rmSync(file, { force: true });
  }
}

function lockOn(file: string, own: InstanceRecord): InstanceLock {
  return {
    publish(port, token) {
      fs.writeFileSync(file, JSON.stringify({ ...own, port, token }), { mode: 0o600 });
    },
    release() {
      if (read(file)?.pid === own.pid) {
        fs.rmSync(file, { force: true });
      }
    },
  };
}
