import fs from 'node:fs';
import path from 'node:path';

import {
  isQuarantined,
  parseQuarantine,
  QUARANTINE_FILE,
  QUARANTINE_MAX_DAYS,
  type QuarantineEntry,
  readQuarantine,
} from '@comdirect-qa/cova-core/config';

import type { QaProblem } from '../commands/frontMatter.js';
import { hasTestTitled, parseSpecLink } from '../commands/library.js';
import { CliError } from '../output.js';
import { isJiraKey } from './jiraKeys.js';

const DAY = 86_400_000;

export const isoDate = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** Whether the test a link names is there: `spec/….spec.ts#<title>`. */
function testExists(root: string, test: string): boolean {
  const { file, test: title } = parseSpecLink(test);
  const absolute = path.resolve(root, file);
  return (
    absolute.startsWith(path.resolve(root, 'spec') + path.sep) &&
    fs.existsSync(absolute) &&
    title !== undefined &&
    hasTestTitled(fs.readFileSync(absolute, 'utf8'), title)
  );
}

/** What `cova qa check` says about the quarantine: entries that ended, are too long or name no test. */
export function quarantineProblems(root: string, now = new Date()): QaProblem[] {
  const problem = (level: QaProblem['level'], message: string) => ({ level, file: QUARANTINE_FILE, message });
  let entries: QuarantineEntry[];
  try {
    entries = readQuarantine(root);
  } catch (error) {
    return [problem('error', (error as Error).message)];
  }
  const latest = isoDate(now.getTime() + QUARANTINE_MAX_DAYS * DAY);
  return entries.flatMap((entry) => [
    ...(testExists(root, entry.test) ? [] : [problem('error', `${entry.test} does not exist – remove it`)]),
    ...(entry.until > latest
      ? [problem('error', `${entry.test}: at most ${QUARANTINE_MAX_DAYS} days, not until ${entry.until}`)]
      : []),
    ...(isQuarantined(entry, now)
      ? []
      : [problem('warning', `${entry.test} runs again since ${entry.until} – remove the entry`)]),
  ]);
}

function write(root: string, entries: QuarantineEntry[]): void {
  const file = path.join(root, QUARANTINE_FILE);
  if (entries.length === 0) {
    fs.rmSync(file, { force: true });
    return;
  }
  const sorted = [...entries].sort((a, b) => a.test.localeCompare(b.test));
  const text = `${JSON.stringify(sorted, null, 2)}\n`;
  parseQuarantine(text);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** Takes a test out of the runs for `days` days; an entry that exists is replaced. */
export function quarantine(
  root: string,
  request: { test: string; reason: string; days: number; jira?: string },
  now = Date.now(),
): QuarantineEntry {
  const { test, days } = request;
  const reason = request.reason.replace(/\s+/g, ' ').trim();
  if (!testExists(root, test)) {
    throw new CliError(`There is no test ${test}.`);
  }
  if (!reason) {
    throw new CliError('Say why the test is unstable.');
  }
  if (!Number.isInteger(days) || days < 1 || days > QUARANTINE_MAX_DAYS) {
    throw new CliError(`A quarantine lasts 1 to ${QUARANTINE_MAX_DAYS} days.`);
  }
  if (request.jira && !isJiraKey(request.jira)) {
    throw new CliError('Name the ticket by its Jira key, e.g. SHOP-123.');
  }
  const entry: QuarantineEntry = {
    test,
    reason,
    until: isoDate(now + days * DAY),
    ...(request.jira ? { jira: request.jira } : {}),
  };
  write(root, [...readQuarantine(root).filter((other) => other.test !== test), entry]);
  return entry;
}

/** Ends the quarantine of a test: it runs again. */
export function release(root: string, test: string): void {
  const entries = readQuarantine(root);
  if (!entries.some((entry) => entry.test === test)) {
    throw new CliError(`${test} is not in quarantine.`);
  }
  write(
    root,
    entries.filter((entry) => entry.test !== test),
  );
}
