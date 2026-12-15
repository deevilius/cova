import fs from 'node:fs';
import path from 'node:path';

import { OUTPUT_DIR } from '@comdirect-qa/cova-core/config';

import { listStageReports } from '../../commands/run.js';
import { type FailedTest, readSummary, type RunSummary } from '../../commands/summary.js';
import type { ProjectInfo } from '../../workspace.js';

/** The last run of a project in a stage, read from `target/<stage>/results.json`. */
export interface RunRecord {
  project: ProjectInfo;
  stage: string;
  /** When the results were written (ms epoch). */
  finished: number;
  summary: RunSummary;
  /** Which HTML reports exist for this stage. */
  reports: { serenity: boolean; playwright: boolean };
}

/** The last runs of the projects, one per project × stage, most recent first. */
export function collectRuns(projects: ProjectInfo[]): RunRecord[] {
  return projects
    .flatMap((project) => {
      const target = path.join(project.root, OUTPUT_DIR);
      if (!fs.existsSync(target)) {
        return [];
      }
      const serenity = new Set(listStageReports(project.root, 'serenity').map((report) => report.stage));
      const playwright = new Set(listStageReports(project.root, 'playwright').map((report) => report.stage));
      return fs
        .readdirSync(target, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .flatMap((entry): RunRecord[] => {
          const file = path.join(target, entry.name, 'results.json');
          const summary = readSummary(project.root, entry.name);
          if (!summary) {
            return [];
          }
          return [
            {
              project,
              stage: entry.name,
              finished: fs.statSync(file).mtimeMs,
              summary,
              reports: { serenity: serenity.has(entry.name), playwright: playwright.has(entry.name) },
            },
          ];
        });
    })
    .sort((a, b) => b.finished - a.finished);
}

export type ResultRow =
  | { kind: 'run'; run: RunRecord }
  | { kind: 'test'; run: RunRecord; test: FailedTest; status: 'failed' | 'flaky' };

/** Rows of the view: every run, followed by its failed and then its flaky tests. */
export function buildRows(runs: RunRecord[]): ResultRow[] {
  return runs.flatMap((run) => [
    { kind: 'run' as const, run },
    ...run.summary.failures.map((test) => ({ kind: 'test' as const, run, test, status: 'failed' as const })),
    ...run.summary.flakes.map((test) => ({ kind: 'test' as const, run, test, status: 'flaky' as const })),
  ]);
}

/** What the view was left with; the caller carries it out. */
export type ResultAction =
  | { kind: 'rerun'; run: RunRecord }
  | { kind: 'serenity'; run: RunRecord }
  | { kind: 'playwright'; run: RunRecord }
  | { kind: 'trace'; run: RunRecord; trace: string }
  | { kind: 'debug'; run: RunRecord; test: FailedTest };

/** Key → action available on a row, in the order the key hints show them. */
export function actionsFor(
  row: ResultRow | undefined,
): Array<{ key: string; label: string; action: ResultAction }> {
  if (!row) {
    return [];
  }
  const { run } = row;
  return [
    ...(run.summary.failures.length > 0
      ? [{ key: 'r', label: 're-run failed', action: { kind: 'rerun' as const, run } }]
      : []),
    ...(row.kind === 'test' && row.test.trace
      ? [{ key: 't', label: 'trace', action: { kind: 'trace' as const, run, trace: row.test.trace } }]
      : []),
    ...(row.kind === 'test'
      ? [{ key: 'd', label: 'debug', action: { kind: 'debug' as const, run, test: row.test } }]
      : []),
    ...(run.reports.serenity
      ? [{ key: 's', label: 'Serenity', action: { kind: 'serenity' as const, run } }]
      : []),
    ...(run.reports.playwright
      ? [{ key: 'p', label: 'Playwright report', action: { kind: 'playwright' as const, run } }]
      : []),
  ];
}

/** `just now`, `5 min ago`, `3 h ago`, `2 days ago` */
export function ago(time: number, now = Date.now()): string {
  const minutes = Math.floor((now - time) / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${hours} h ago`;
  }
  const days = Math.floor(hours / 24);
  return `${days} day${days === 1 ? '' : 's'} ago`;
}
