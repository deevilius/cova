import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

import { testCaseIdsOf } from '../annotations/testCase';
import { createRedactor, type Redactor } from './redact';
import { type RedactingHtmlReporterConfig, resolveRedaction } from './RedactingHtmlReporter';

/** Environment variable with which `cova run` asks for live events of a run (value `ipc`). */
export const COVA_EVENTS = 'COVA_EVENTS';

/** How a test ended, from the point of view of the run: `flaky` passed only after a retry. */
export type TestOutcome = 'passed' | 'failed' | 'flaky' | 'skipped';

/** Live events of a Playwright run, sent to the `cova` process that started it. */
export type CovaRunEvent =
  | {
      type: 'begin';
      /** Number of tests (test × Playwright project) the run will execute. */
      total: number;
      /** Playwright projects of the run with their number of tests, e.g. `int-chromium`, `int-api`. */
      projects: Array<{ name: string; total: number }>;
      workers: number;
    }
  | {
      type: 'testBegin';
      id: string;
      title: string;
      /** Spec file relative to the test directory, with line, e.g. `web/cart.spec.ts:12`. */
      location: string;
      project: string;
      retry: number;
      /** Ids of the library test cases the test is linked to with `testCase(…)`, if any. */
      testCases?: string[];
    }
  | {
      type: 'testEnd';
      id: string;
      title: string;
      location: string;
      project: string;
      retry: number;
      /** Ids of the library test cases the test is linked to with `testCase(…)`, if any. */
      testCases?: string[];
      /** Status of this attempt. */
      status: TestResult['status'];
      /** Outcome of the test so far; `failed` may still become `flaky` on a retry. */
      outcome: TestOutcome;
      /** `true` when another attempt follows. */
      willRetry: boolean;
      duration: number;
      /** First lines of the error message, redacted. */
      error?: string;
    }
  | { type: 'end'; status: FullResult['status']; duration: number };

export interface CovaEventReporterOptions {
  /** What to redact from error messages – the same settings as the HTML report. */
  redact?: RedactingHtmlReporterConfig['redact'];
  /** Receives the events. Default: the IPC channel to the parent process (`process.send`). */
  send?: (event: CovaRunEvent) => void;
}

const ERROR_LINES = 12;
// eslint-disable-next-line no-control-regex -- error messages of Playwright contain terminal colour codes
const ANSI = /\x1b\[[0-9;]*m/g;

/**
 * Playwright reporter that streams the progress of a run as {@link CovaRunEvent}s to the `cova` process that
 * started it – the source of the live dashboard of `cova run`. Error messages are redacted like the HTML report.
 * Added by {@link defineCovaConfig} only when `COVA_EVENTS=ipc` is set and an IPC channel exists.
 */
export default class CovaEventReporter implements Reporter {
  private readonly send: (event: CovaRunEvent) => void;
  private readonly redact: Redactor;
  private rootDir = '';

  constructor(options: CovaEventReporterOptions = {}) {
    this.send = options.send ?? ((event) => process.send?.(event));
    this.redact = createRedactor(resolveRedaction(options.redact));
  }

  printsToStdio(): boolean {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.rootDir = config.rootDir;
    this.send({
      type: 'begin',
      total: suite.allTests().length,
      // the root suite has one child suite per Playwright project
      projects: suite.suites.map((projectSuite) => ({
        name: projectSuite.project()?.name ?? projectSuite.title,
        total: projectSuite.allTests().length,
      })),
      workers: config.workers,
    });
  }

  onTestBegin(test: TestCase, result: TestResult): void {
    this.send({ type: 'testBegin', ...this.describe(test), retry: result.retry });
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const willRetry =
      result.status !== 'passed' && result.status !== 'skipped' && result.retry < test.retries;
    const error = result.errors[0]?.message ?? result.error?.message;
    this.send({
      type: 'testEnd',
      ...this.describe(test),
      retry: result.retry,
      status: result.status,
      outcome: outcomeOf(test),
      willRetry,
      duration: result.duration,
      ...(error ? { error: this.cleanError(error) } : {}),
    });
  }

  onEnd(result: FullResult): void {
    this.send({ type: 'end', status: result.status, duration: result.duration });
  }

  private describe(test: TestCase) {
    const file = test.location.file.startsWith(this.rootDir)
      ? test.location.file.slice(this.rootDir.length).replace(/^[\\/]+/, '')
      : test.location.file;
    const testCases = testCaseIdsOf(test.annotations ?? []);
    return {
      id: test.id,
      title: test.title,
      location: `${file.replace(/\\/g, '/')}:${test.location.line}`,
      project: test.parent.project()?.name ?? '',
      ...(testCases.length > 0 ? { testCases } : {}),
    };
  }

  private cleanError(message: string): string {
    const plain = message.replace(ANSI, '').split('\n').slice(0, ERROR_LINES).join('\n');
    return String(this.redact(plain));
  }
}

function outcomeOf(test: TestCase): TestOutcome {
  switch (test.outcome()) {
    case 'expected':
      return 'passed';
    case 'flaky':
      return 'flaky';
    case 'skipped':
      return 'skipped';
    default:
      return 'failed';
  }
}
