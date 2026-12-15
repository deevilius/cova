import type { TestCase } from '../../commands/list.js';

/** A test is identified by its location, which is also how Playwright is told to run it. */
export const testId = (test: TestCase): string => `${test.file}:${test.line}`;

/**
 * Tests matching the filter: every word must appear in the title, the file or a tag (case-insensitive). A word
 * starting with `@` must be a tag (prefix), e.g. `@smo cart`.
 */
export function filterTests(tests: TestCase[], query: string): TestCase[] {
  const words = query
    .toLowerCase()
    .split(/[\s,]+/)
    .filter(Boolean);
  if (words.length === 0) {
    return tests;
  }
  return tests.filter((test) => {
    const tags = test.tags.map((tag) => tag.toLowerCase());
    const text = `${test.title} ${test.file}`.toLowerCase();
    return words.every((word) =>
      word.startsWith('@')
        ? tags.some((tag) => tag.startsWith(word))
        : text.includes(word) || tags.includes(`@${word}`),
    );
  });
}

export type Row = { kind: 'file'; file: string; tests: TestCase[] } | { kind: 'test'; test: TestCase };

/** Rows of the browser: each spec file followed by its tests, in the order Playwright lists them. */
export function buildRows(tests: TestCase[]): Row[] {
  const files = new Map<string, TestCase[]>();
  for (const test of tests) {
    files.set(test.file, [...(files.get(test.file) ?? []), test]);
  }
  return [...files].flatMap(([file, fileTests]) => [
    { kind: 'file' as const, file, tests: fileTests },
    ...fileTests.map((test) => ({ kind: 'test' as const, test })),
  ]);
}

/** The tests a row stands for: one test, or all (visible) tests of a file. */
export const testsOf = (row: Row): TestCase[] => (row.kind === 'file' ? row.tests : [row.test]);

/** Selects the tests, or deselects them if all of them are selected already. */
export function toggle(selected: ReadonlySet<string>, tests: TestCase[]): Set<string> {
  const ids = tests.map(testId);
  const next = new Set(selected);
  const all = ids.every((id) => next.has(id));
  for (const id of ids) {
    if (all) {
      next.delete(id);
    } else {
      next.add(id);
    }
  }
  return next;
}

/** `none`, `some` or `all` of the tests are selected – the check box of a file row. */
export function selectionState(selected: ReadonlySet<string>, tests: TestCase[]): 'none' | 'some' | 'all' {
  const count = tests.filter((test) => selected.has(testId(test))).length;
  return count === 0 ? 'none' : count === tests.length ? 'all' : 'some';
}

/**
 * Playwright arguments that run exactly the chosen tests: a whole file as its path, single tests as `file:line`.
 * Choosing every test of the project needs no argument at all.
 */
export function locationArgs(chosen: TestCase[], all: TestCase[]): string[] {
  const ids = new Set(chosen.map(testId));
  if (all.every((test) => ids.has(testId(test)))) {
    return [];
  }
  const byFile = new Map<string, TestCase[]>();
  for (const test of all) {
    byFile.set(test.file, [...(byFile.get(test.file) ?? []), test]);
  }
  return [...byFile].flatMap(([file, tests]) => {
    const picked = tests.filter((test) => ids.has(testId(test)));
    if (picked.length === 0) {
      return [];
    }
    return picked.length === tests.length ? [file] : picked.map(testId);
  });
}
