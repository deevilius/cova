import fs from 'node:fs';
import path from 'node:path';

import type { RunSummary } from '../commands/summary.js';
import { findWorkspace } from '../workspace.js';

/** One run of a project in a stage, as the results screen and home show its trend. */
export interface HistoryEntry {
  /** Folder name of the project. */
  project: string;
  stage: string;
  /** When the run ended (ms epoch). */
  finished: number;
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
  /** Milliseconds. */
  duration: number;
}

/** Git-ignored like everything under target/ (next to the memory of the last run). */
export const HISTORY_FILE = path.join('target', '.cova', 'history.json');

/** Runs kept – enough for a trend, small enough to read at every start. */
export const HISTORY_SIZE = 200;

function historyFile(cwd: string): string {
  return path.join(findWorkspace(cwd)?.root ?? cwd, HISTORY_FILE);
}

export function readHistory(cwd = process.cwd()): HistoryEntry[] {
  try {
    const value = JSON.parse(fs.readFileSync(historyFile(cwd), 'utf8')) as unknown;
    return Array.isArray(value) ? (value as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

/** Best effort, like the memory: a read-only checkout must not break a run. */
export function recordRun(root: string, stage: string, summary: RunSummary, finished = Date.now()): void {
  try {
    const file = historyFile(root);
    const entry: HistoryEntry = {
      project: path.basename(root),
      stage,
      finished,
      passed: summary.passed,
      failed: summary.failed,
      flaky: summary.flaky,
      skipped: summary.skipped,
      duration: summary.duration,
    };
    const history = [...readHistory(root), entry].slice(-HISTORY_SIZE);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(history)}\n`);
  } catch {
    // ignore
  }
}

/** The runs of a project in a stage, oldest first, at most `count`. */
export function historyOf(
  history: HistoryEntry[],
  project: string,
  stage: string,
  count = 12,
): HistoryEntry[] {
  return history.filter((entry) => entry.project === project && entry.stage === stage).slice(-count);
}
