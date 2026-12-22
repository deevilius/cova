import fs from 'node:fs';
import path from 'node:path';

/**
 * Unstable tests a project has taken out of its runs for a limited time (docs/decisions/0013-test-history-and-quarantine.md):
 * `qa/quarantine.json`, reviewed in Git like the tests. After `until` a test runs again without anybody doing anything.
 */
export interface QuarantineEntry {
  /** Spec file and title of the test: `spec/web/shop/cart/cart.spec.ts#lets a customer …`. */
  test: string;
  /** Why it is unstable, for the team. */
  reason: string;
  /** Last day of the quarantine, `yyyy-mm-dd`. */
  until: string;
  /** Jira ticket that repairs it. */
  jira?: string;
}

export const QUARANTINE_FILE = 'qa/quarantine.json';
/** Longest quarantine: whoever needs more decides again. */
export const QUARANTINE_MAX_DAYS = 30;
/** Environment variable; `off` runs the tests in quarantine as well (`cova run --quarantined`, listing tests). */
export const COVA_QUARANTINE = 'COVA_QUARANTINE';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** The entries of a quarantine file. Throws with what is wrong – a broken file must not switch tests on or off. */
export function parseQuarantine(text: string): QuarantineEntry[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    throw new Error(`${QUARANTINE_FILE} is not valid JSON: ${(error as Error).message}`, { cause: error });
  }
  if (!Array.isArray(value)) {
    throw new Error(`${QUARANTINE_FILE} must be a list of { test, reason, until }.`);
  }
  return value.map((entry: Partial<QuarantineEntry> | null, index) => {
    const texts = [entry?.test, entry?.reason, entry?.until];
    if (
      texts.some((item) => typeof item !== 'string' || item.trim() === '') ||
      !/^spec\/.+\.spec\.ts#.+/.test(entry!.test!) ||
      !DATE.test(entry!.until!) ||
      Number.isNaN(Date.parse(entry!.until!))
    ) {
      throw new Error(
        `${QUARANTINE_FILE}: entry ${index + 1} needs test (spec/….spec.ts#<title>), reason and until (yyyy-mm-dd).`,
      );
    }
    return entry as QuarantineEntry;
  });
}

/** The quarantine of a project; empty without the file. */
export function readQuarantine(projectRoot: string): QuarantineEntry[] {
  const file = path.join(projectRoot, QUARANTINE_FILE);
  return fs.existsSync(file) ? parseQuarantine(fs.readFileSync(file, 'utf8')) : [];
}

/** Whether the quarantine still holds: up to and including its last day. */
export const isQuarantined = (entry: QuarantineEntry, now = new Date()): boolean =>
  entry.until >= now.toISOString().slice(0, 10);

/**
 * Matches the tests of the entries in what Playwright compares with `--grep`: project, file, describe titles, title and
 * tags, separated by spaces. Undefined without entries.
 */
export function quarantinePattern(entries: QuarantineEntry[]): RegExp | undefined {
  if (entries.length === 0) {
    return undefined;
  }
  const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const tests = entries.map(({ test }) => {
    const hash = test.indexOf('#');
    const file = escape(test.slice('spec/'.length, hash)).replaceAll('/', '[\\\\/]');
    return `(?:^|\\s)${file}\\s(?:.*\\s)?${escape(test.slice(hash + 1))}(?=\\s@|\\s*$)`;
  });
  return new RegExp(tests.join('|'));
}
