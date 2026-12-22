import fs from 'node:fs';
import path from 'node:path';

import { OUTPUT_DIR } from '@comdirect-qa/cova-core/config';

import { classifyFailure, type Verdict } from '../quality/failures.js';
import { box, formatDuration, stripAnsi, style, symbols } from '../ui/theme.js';

export interface FailedTest {
  title: string;
  location: string;
  project: string;
  /** First line of the error. */
  error: string;
  /** The error message as Playwright wrote it, without colours (at most `ERROR_LINES` lines). */
  details?: string;
  /** Whether the product, the test or the environment is the likely reason, and why. */
  verdict: Verdict;
  /** Library cases the test proves. */
  caseIds?: string[];
  /** Absolute path of the trace of the last attempt, if one was recorded. */
  trace?: string;
}

/** Lines of an error message kept for the details. */
export const ERROR_LINES = 20;

export interface RunSummary {
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
  duration: number;
  /** Per Playwright project, e.g. `{ 'int-chromium': { passed: 3, failed: 1, ... } }`. */
  projects: Record<string, { passed: number; failed: number; flaky: number; skipped: number }>;
  failures: FailedTest[];
  /** Tests that failed first and passed on a retry. */
  flakes: FailedTest[];
}

export interface JsonResultSuite {
  title: string;
  file?: string;
  specs?: Array<{
    title: string;
    file: string;
    line: number;
    tests: Array<{
      projectName: string;
      status: 'expected' | 'unexpected' | 'flaky' | 'skipped';
      annotations?: Array<{ type: string; description?: string }>;
      results: Array<{
        status: string;
        retry?: number;
        error?: { message?: string };
        attachments?: Array<{ name: string; path?: string; contentType?: string }>;
      }>;
    }>;
  }>;
  suites?: JsonResultSuite[];
}

export interface JsonResults {
  stats: { duration: number; expected: number; unexpected: number; flaky: number; skipped: number };
  suites: JsonResultSuite[];
}

/** Counts results per status and project and collects the failures of a Playwright JSON report. */
export function summarize(results: JsonResults): RunSummary {
  const summary: RunSummary = {
    passed: 0,
    failed: 0,
    flaky: 0,
    skipped: 0,
    duration: results.stats.duration,
    projects: {},
    failures: [],
    flakes: [],
  };
  const statusKey = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' } as const;

  const walk = (suite: JsonResultSuite, titles: string[], isFile = false) => {
    // top-level suites are files: their title is the file path, not a describe block
    const path = isFile ? titles : [...titles, suite.title].filter(Boolean);
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const key = statusKey[test.status];
        summary[key]++;
        const project = (summary.projects[test.projectName] ??= {
          passed: 0,
          failed: 0,
          flaky: 0,
          skipped: 0,
        });
        project[key]++;
        if (test.status === 'unexpected' || test.status === 'flaky') {
          const message = stripAnsi(test.results.map((result) => result.error?.message).find(Boolean) ?? '');
          const trace = test.results
            .flatMap((result) => result.attachments ?? [])
            .filter((attachment) => attachment.name === 'trace' && attachment.path)
            .at(-1)?.path;
          const caseIds = (test.annotations ?? [])
            .filter(({ type, description }) => type === 'test-case' && description)
            .map(({ description }) => description!);
          const entry: FailedTest = {
            title: [...path, spec.title].join(' › '),
            location: `${spec.file.replaceAll('\\', '/')}:${spec.line}`,
            project: test.projectName,
            error:
              message
                .split('\n')
                .map((line) => line.trim())
                .find(Boolean) ?? '',
            ...(message ? { details: message.trimEnd().split('\n').slice(0, ERROR_LINES).join('\n') } : {}),
            verdict: classifyFailure(message),
            ...(caseIds.length ? { caseIds: [...new Set(caseIds)] } : {}),
            ...(trace ? { trace } : {}),
          };
          (test.status === 'unexpected' ? summary.failures : summary.flakes).push(entry);
        }
      }
    }
    for (const child of suite.suites ?? []) {
      walk(child, path);
    }
  };
  for (const suite of results.suites) {
    walk(suite, [], true);
  }
  return summary;
}

/** Reads `target/<stage>/results.json` of a project, if written since `since` (ms epoch). */
export function readSummary(root: string, stage: string, since = 0): RunSummary | undefined {
  const file = path.join(root, OUTPUT_DIR, stage, 'results.json');
  try {
    if (fs.statSync(file).mtimeMs < since) {
      return undefined;
    }
    return summarize(JSON.parse(fs.readFileSync(file, 'utf8')) as JsonResults);
  } catch {
    return undefined;
  }
}

/** The summary box shown after a run. */
export function formatSummary(
  summary: RunSummary,
  {
    title = 'Result',
    reportHint = true,
    maxFailures = 10,
    stage,
    project,
  }: { title?: string; reportHint?: boolean; maxFailures?: number; stage?: string; project?: string } = {},
): string {
  // -p keeps the hints working at the repository root, where several projects exist.
  const envOption = `${project ? ` -p ${project}` : ''}${stage ? ` --stage ${stage}` : ''}`;
  const total = summary.passed + summary.failed + summary.flaky + summary.skipped;
  const ok = summary.failed === 0;
  const counts = [
    style.green(`${symbols.ok} ${summary.passed} passed`),
    summary.failed > 0
      ? style.red(`${symbols.fail} ${summary.failed} failed`)
      : style.dim(`${symbols.fail} 0 failed`),
    summary.flaky > 0 ? style.yellow(`${symbols.flaky} ${summary.flaky} flaky`) : undefined,
    summary.skipped > 0 ? style.dim(`${symbols.skip} ${summary.skipped} skipped`) : undefined,
  ].filter(Boolean);

  const lines = [
    `${counts.join('   ')}   ${style.dim(`${total} ${total === 1 ? 'test' : 'tests'} · ${formatDuration(summary.duration)}`)}`,
  ];

  const projects = Object.entries(summary.projects);
  if (projects.length > 1) {
    lines.push('');
    const width = Math.max(...projects.map(([name]) => name.length));
    for (const [name, counts] of projects) {
      const status = counts.failed > 0 ? style.red(symbols.fail) : style.green(symbols.ok);
      const detail = [
        `${counts.passed} passed`,
        counts.failed ? style.red(`${counts.failed} failed`) : '',
        counts.flaky ? style.yellow(`${counts.flaky} flaky`) : '',
        counts.skipped ? style.dim(`${counts.skipped} skipped`) : '',
      ]
        .filter(Boolean)
        .join(style.dim(' · '));
      lines.push(`${status} ${name.padEnd(width)}  ${detail}`);
    }
  }

  if (summary.failures.length > 0) {
    lines.push('', style.bold('Failed'));
    for (const failure of summary.failures.slice(0, maxFailures)) {
      lines.push(`${style.red(symbols.fail)} ${failure.title} ${style.dim(`[${failure.project}]`)}`);
      lines.push(`  ${style.dim(failure.location)}`);
      if (failure.error) {
        lines.push(`  ${style.red(truncate(failure.error, 100))}`);
      }
    }
    if (summary.failures.length > maxFailures) {
      lines.push(style.dim(`… and ${summary.failures.length - maxFailures} more`));
    }
  }

  if (reportHint) {
    lines.push(
      '',
      style.dim(
        `Reports: ${style.secondary(`cova report${envOption}`)}  ·  ${style.secondary(`cova report${envOption} --playwright`)} (traces)`,
      ),
    );
    if (summary.failures.length > 0) {
      lines.push(
        style.dim(`Re-run failures: ${style.secondary(`cova run${envOption} --last-failed`)}`),
        style.dim(
          `Step through a test: ${style.secondary(`cova debug <spec>:<line>${envOption}`)}  ·  ask AI why: ${style.secondary('cova ai heal')}  ·  help: ${style.secondary('cova docs reports')}`,
        ),
      );
    }
  }

  return box(lines, { title, color: ok ? style.green : style.red });
}

function truncate(text: string, length: number): string {
  return text.length > length ? `${text.slice(0, length - 1)}…` : text;
}
