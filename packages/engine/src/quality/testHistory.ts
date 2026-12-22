import fs from 'node:fs';
import path from 'node:path';

import { findWorkspace } from '../workspace.js';
import { classifyFailure } from './failures.js';
import { readReport, type Report, reportTests } from './results.js';

/**
 * How every test ended in its last runs on this machine (docs/decisions/0013-test-history-and-quarantine.md), one
 * letter per run: `p` passed, `l` flaky (passed on a retry), `f` failed, `e` failed because of the environment.
 */
export type TestHistory = Record<string, { outcomes: string; last: number }>;

/** Git-ignored like everything under target/, next to the trend of the runs. */
export const TEST_HISTORY_FILE = path.join('target', '.cova', 'tests.json');
/** Runs kept per test. */
export const TEST_HISTORY_SIZE = 30;
/** A test without a run for so long is forgotten: it was renamed or deleted. */
const FORGET_AFTER = 90 * 86_400_000;

const historyFile = (root: string) => path.join(findWorkspace(root)?.root ?? root, TEST_HISTORY_FILE);

/** Key of a test in a stage: `demo/test/spec/web/cart.spec.ts#lets a customer …`. */
export const historyKey = (project: string, stage: string, test: string) => `${project}/${stage}/${test}`;

export function readTestHistory(root: string): TestHistory {
  try {
    const value = JSON.parse(fs.readFileSync(historyFile(root), 'utf8')) as unknown;
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as TestHistory) : {};
  } catch {
    return {};
  }
}

const RANK = 'pelf';

/** One letter per test of a report – of several browsers the worst. Skipped tests say nothing. */
export function outcomesOf(report: Report): Map<string, string> {
  const outcomes = new Map<string, string>();
  for (const test of reportTests(report)) {
    if (test.status === 'skipped') {
      continue;
    }
    const letter =
      test.status === 'passed'
        ? 'p'
        : test.status === 'flaky'
          ? 'l'
          : classifyFailure(test.error ?? '').kind === 'environment'
            ? 'e'
            : 'f';
    const key = `${test.file}#${test.title}`;
    const known = outcomes.get(key);
    if (!known || RANK.indexOf(letter) > RANK.indexOf(known)) {
      outcomes.set(key, letter);
    }
  }
  return outcomes;
}

/** Adds the last run of a project in a stage. Best effort: a read-only checkout must not break a run. */
export function recordTests(projectRoot: string, stage: string): void {
  try {
    const read = readReport(projectRoot, stage);
    if (!read) {
      return;
    }
    const history = Object.fromEntries(
      Object.entries(readTestHistory(projectRoot)).filter(
        ([, { last }]) => last > read.finished - FORGET_AFTER,
      ),
    );
    for (const [test, letter] of outcomesOf(read.report)) {
      const key = historyKey(path.basename(projectRoot), stage, test);
      history[key] = {
        outcomes: ((history[key]?.outcomes ?? '') + letter).slice(-TEST_HISTORY_SIZE),
        last: read.finished,
      };
    }
    const file = historyFile(projectRoot);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(history)}\n`);
  } catch {
    // ignore
  }
}

/** A test whose result changes although nobody repaired or broke anything – as far as the runs show it. */
export interface UnstableTest {
  /** `spec/….spec.ts#<title>`, as in the library and the quarantine. */
  test: string;
  stage: string;
  outcomes: string;
  last: number;
  /** Runs in which the test passed only on a retry. */
  flaky: number;
  /** How often it changed between passed and failed. */
  changes: number;
  /** Share of the runs that were flaky or changed the result, 0–1. */
  rate: number;
}

/**
 * The unstable tests of a project, the worst first: at least one flaky run, or a result that went back and forth. A test
 * that fails since a day is not unstable, it is broken; a stage that was down says nothing about the test.
 */
export function unstableTests(history: TestHistory, project: string): UnstableTest[] {
  return Object.entries(history)
    .filter(([key]) => key.startsWith(`${project}/`))
    .flatMap(([key, { outcomes, last }]) => {
      const [, stage, ...rest] = key.split('/');
      const own = outcomes.replaceAll('e', '');
      const flaky = [...own].filter((letter) => letter === 'l').length;
      const solid = own.replaceAll('l', '');
      const changes = [...solid].filter((letter, index) => index > 0 && letter !== solid[index - 1]).length;
      if (flaky === 0 && changes < 2) {
        return [];
      }
      const rate = Math.min(1, (flaky + Math.ceil(changes / 2)) / own.length);
      return [{ test: rest.join('/'), stage: stage!, outcomes, last, flaky, changes, rate }];
    })
    .sort((a, b) => b.rate - a.rate || b.outcomes.length - a.outcomes.length || a.test.localeCompare(b.test));
}
