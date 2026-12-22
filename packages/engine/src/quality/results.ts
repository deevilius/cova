import fs from 'node:fs';
import path from 'node:path';

/**
 * The last local result of every library case: the tests of `target/<stage>/results.json` (Playwright's JSON report
 * of `cova run`) that name their case with `testCase('<ID>')`.
 */

export type CaseResultStatus = 'passed' | 'failed' | 'flaky' | 'skipped';

export interface CaseResult {
  status: CaseResultStatus;
  stage: string;
  /** When the report was written (ms epoch). */
  finished: number;
  /** `spec/web/shop/cart/cart.spec.ts#lets a customer …` */
  test: string;
}

/** The part of a Playwright JSON report this module reads. */
export interface ReportSuite {
  specs?: Array<{
    title: string;
    file: string;
    tests: Array<{
      status: 'expected' | 'unexpected' | 'flaky' | 'skipped';
      annotations?: Array<{ type: string; description?: string }>;
      results?: Array<{ duration?: number; startTime?: string; error?: { message?: string } }>;
    }>;
  }>;
  suites?: ReportSuite[];
}

export interface Report {
  config?: { rootDir?: string };
  suites: ReportSuite[];
}

const STATUS = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' } as const;
/** The worse of two results of the same case (several browsers, several tests). */
const RANK: Record<CaseResultStatus, number> = { failed: 3, flaky: 2, passed: 1, skipped: 0 };

export interface ReportTest {
  caseIds: string[];
  /** The spec file relative to the project, e.g. `spec/web/shop/cart/cart.spec.ts`. */
  file: string;
  title: string;
  status: CaseResultStatus;
  durationMs: number;
  started?: Date;
  /** Message of the last attempt that failed. */
  error?: string;
}

/** Every test of a report, once per browser, with the case ids of its `test-case` annotations. */
export function reportTests(report: Report): ReportTest[] {
  const tests: ReportTest[] = [];
  const walk = (suite: ReportSuite) => {
    for (const spec of suite.specs ?? []) {
      for (const test of spec.tests) {
        const caseIds = [
          ...new Set(
            (test.annotations ?? [])
              .filter((annotation) => annotation.type === 'test-case' && annotation.description)
              .map((annotation) => annotation.description!),
          ),
        ];
        const results = test.results ?? [];
        const last = results.at(-1);
        tests.push({
          caseIds,
          file: `spec/${spec.file.replace(/\\/g, '/')}`,
          title: spec.title,
          status: STATUS[test.status],
          durationMs: results.reduce((sum, result) => sum + (result.duration ?? 0), 0),
          ...(results[0]?.startTime ? { started: new Date(results[0].startTime) } : {}),
          ...(test.status === 'unexpected' && last?.error?.message ? { error: last.error.message } : {}),
        });
      }
    }
    suite.suites?.forEach(walk);
  };
  report.suites.forEach(walk);
  return tests;
}

/** Reads `target/<stage>/results.json` of a project; undefined when it is missing or broken. */
export function readReport(
  projectRoot: string,
  stage: string,
): { report: Report; finished: number } | undefined {
  const file = path.join(projectRoot, 'target', stage, 'results.json');
  try {
    return {
      report: JSON.parse(fs.readFileSync(file, 'utf8')) as Report,
      finished: fs.statSync(file).mtimeMs,
    };
  } catch {
    return undefined;
  }
}

/** The newest result of every case over all stages of a project (the worst of its tests in that report). */
export function caseResults(projectRoot: string): Map<string, CaseResult> {
  const results = new Map<string, CaseResult>();
  let stages: string[];
  try {
    stages = fs
      .readdirSync(path.join(projectRoot, 'target'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
      .map((entry) => entry.name);
  } catch {
    return results;
  }
  for (const stage of stages) {
    const read = readReport(projectRoot, stage);
    if (!read) {
      continue;
    }
    for (const test of reportTests(read.report)) {
      for (const id of test.caseIds) {
        const known = results.get(id);
        const result: CaseResult = {
          status: test.status,
          stage,
          finished: read.finished,
          test: `${test.file}#${test.title}`,
        };
        if (
          !known ||
          read.finished > known.finished ||
          (read.finished === known.finished && RANK[test.status] > RANK[known.status])
        ) {
          results.set(id, result);
        }
      }
    }
  }
  return results;
}
