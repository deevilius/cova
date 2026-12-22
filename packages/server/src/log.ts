import fs from 'node:fs';
import path from 'node:path';

import { redact } from '@comdirect-qa/cova-integrations';

import type { SyncStatus } from './sync.js';
import type { TaskSnapshot } from './tasks.js';

/** The log starts anew at this size; the previous one stays as `studio.log.1`. */
export const MAX_LOG_BYTES = 1024 * 1024;

export function logFile(root: string): string {
  return path.join(root, 'target', 'studio.log');
}

export type Log = (message: string) => void;

/**
 * The log of COVA Studio (`target/studio.log`) for support: start and stop, runs, sync, errors – one line each,
 * secrets removed. A log that can't be written never stops Studio.
 */
export function openLog(root: string, now: () => Date = () => new Date()): Log {
  const file = logFile(root);
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (fs.existsSync(file) && fs.statSync(file).size > MAX_LOG_BYTES) {
      fs.renameSync(file, `${file}.1`);
    }
  } catch {
    // see above
  }
  return (message) => {
    try {
      fs.appendFileSync(file, `${now().toISOString()} ${redact(message).trimEnd()}\n`);
    } catch {
      // see above
    }
  };
}

/** Turns the live events into log lines: a task or a sync that changed its state, not every progress event. */
export function eventLogger(log: Log): (type: string, data: unknown) => void {
  let lastTask: string | undefined;
  let lastSync: string | undefined;
  return (type, data) => {
    if (type === 'task') {
      const { task } = data as TaskSnapshot;
      const state = task && `${task.id} ${task.status}`;
      if (task && state !== lastTask) {
        const detail = task.error ?? (task.exitCode === undefined ? '' : `exit code ${task.exitCode}`);
        log(`task ${task.status}: ${task.title}${detail ? ` – ${detail}` : ''}`);
      }
      lastTask = state;
    } else if (type === 'sync') {
      const { state, branch, message } = data as SyncStatus;
      const line = `${state}${branch ? ` on ${branch}` : ''}${message ? ` – ${message}` : ''}`;
      if (state !== 'syncing' && line !== lastSync) {
        log(`sync ${line}`);
        lastSync = line;
      }
    }
  };
}
