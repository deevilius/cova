import { execFileSync } from 'node:child_process';
import path from 'node:path';

import { type QuarantineEntry, readQuarantine } from '@comdirect-qa/cova-core/config';

import { formatSpecLink, type LibraryCase, scanLibrary } from '../commands/library.js';
import type { ProjectInfo } from '../workspace.js';
import { caseResults } from './results.js';
import { readTestHistory, type TestHistory, type UnstableTest, unstableTests } from './testHistory.js';

/** A case nobody changed for so long should be read again. */
export const OUTDATED_AFTER_DAYS = 365;
/** Two cases of a domain that share this much of their words are probably the same. */
export const DUPLICATE_FROM = 0.6;

export interface CaseRef {
  id: string;
  title: string;
}

export interface Insights {
  project: string;
  metrics: {
    /** Cases that count: reviewed or published. */
    cases: number;
    automated: number;
    regression: number;
    capabilities: number;
    /** Capabilities with at least one case that counts. */
    covered: number;
    /** Tests that ran on this machine, and how many of them are unstable. */
    tests: number;
    unstable: number;
  };
  domains: Array<{
    name: string;
    title: string;
    capabilities: number;
    covered: number;
    cases: number;
    automated: number;
  }>;
  unstable: UnstableTest[];
  quarantine: QuarantineEntry[];
  care: {
    duplicates: Array<{ first: CaseRef; second: CaseRef; similarity: number }>;
    outdated: Array<CaseRef & { days: number }>;
    /** Automated cases whose test has no result on this machine. */
    unexecuted: CaseRef[];
    uncovered: Array<{ capability: string; title: string; domain: string }>;
  };
}

const counts = (testCase: LibraryCase) => testCase.status === 'reviewed' || testCase.status === 'published';
const isAutomated = (testCase: LibraryCase) => testCase.kind !== 'manual';
const ref = ({ id, title }: LibraryCase): CaseRef => ({ id, title });

const words = (testCase: LibraryCase): Set<string> =>
  new Set(
    [testCase.title, ...testCase.steps, ...testCase.expectedResults]
      .join(' ')
      .toLowerCase()
      .match(/[\p{L}\p{N}]{3,}/gu) ?? [],
  );

/** Share of common words of two sets, 0–1 (Jaccard). */
function similarity(a: Set<string>, b: Set<string>): number {
  const common = [...a].filter((word) => b.has(word)).length;
  return common === 0 ? 0 : common / (a.size + b.size - common);
}

/** Pairs of cases in the same domain that say nearly the same, the most similar first. */
export function duplicateCases(cases: LibraryCase[]): Insights['care']['duplicates'] {
  const active = cases
    .filter((testCase) => testCase.status !== 'obsolete')
    .map((testCase) => ({ testCase, words: words(testCase) }));
  return active
    .flatMap((first, index) =>
      active.slice(index + 1).flatMap((second) => {
        const value =
          first.testCase.domain === second.testCase.domain ? similarity(first.words, second.words) : 0;
        return value >= DUPLICATE_FROM
          ? [{ first: ref(first.testCase), second: ref(second.testCase), similarity: value }]
          : [];
      }),
    )
    .sort((a, b) => b.similarity - a.similarity);
}

/** When the files below `qa/library/` last changed in Git (ms epoch), by path relative to the project. */
export function libraryChanges(root: string): Map<string, number> {
  const changes = new Map<string, number>();
  try {
    const log = execFileSync(
      'git',
      ['log', '--relative', '--name-only', '--format=%x00%ct', '--', 'qa/library'],
      { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] },
    );
    for (const commit of log.split('\0').filter(Boolean)) {
      const [time, ...files] = commit.split('\n').filter(Boolean);
      for (const file of files) {
        if (!changes.has(file)) {
          changes.set(file, Number(time) * 1000);
        }
      }
    }
  } catch {
    // no Git, no history: nothing is outdated
  }
  return changes;
}

/** Everything the screen "Insights" shows about a project: its numbers, unstable tests and what the library needs. */
export function insights(
  project: Pick<ProjectInfo, 'name' | 'root'>,
  {
    now = Date.now(),
    history = readTestHistory(project.root),
    changes = libraryChanges(project.root),
  }: { now?: number; history?: TestHistory; changes?: Map<string, number> } = {},
): Insights {
  const library = scanLibrary(project.root, project.name);
  const active = library.cases.filter(counts);
  const results = caseResults(project.root);
  const own = `${path.basename(project.root)}/`;
  const executed = new Set(
    Object.keys(history)
      .filter((key) => key.startsWith(own))
      .map((key) => key.split('/').slice(2).join('/')),
  );
  const ran = (testCase: LibraryCase) =>
    results.has(testCase.id) ||
    testCase.specs.some((link) =>
      link.test
        ? executed.has(formatSpecLink(link))
        : [...executed].some((test) => test.startsWith(`${link.file}#`)),
    );
  const used = new Set(active.map(({ capability }) => capability));
  const unstable = unstableTests(history, path.basename(project.root));
  return {
    project: project.name,
    metrics: {
      cases: active.length,
      automated: active.filter(isAutomated).length,
      regression: active.filter(({ regression }) => regression).length,
      capabilities: library.capabilities.length,
      covered: library.capabilities.filter(({ name }) => used.has(name)).length,
      tests: executed.size,
      unstable: new Set(unstable.map(({ test }) => test)).size,
    },
    domains: library.domains.map(({ name, title }) => {
      const capabilities = library.capabilities.filter(({ domain }) => domain === name);
      const cases = active.filter(({ domain }) => domain === name);
      return {
        name,
        title,
        capabilities: capabilities.length,
        covered: capabilities.filter((capability) => used.has(capability.name)).length,
        cases: cases.length,
        automated: cases.filter(isAutomated).length,
      };
    }),
    unstable,
    quarantine: readQuarantine(project.root),
    care: {
      duplicates: duplicateCases(library.cases),
      outdated: active
        .flatMap((testCase) => {
          const changed = changes.get(testCase.file);
          const days = changed ? Math.floor((now - changed) / 86_400_000) : 0;
          return days > OUTDATED_AFTER_DAYS ? [{ ...ref(testCase), days }] : [];
        })
        .sort((a, b) => b.days - a.days),
      unexecuted: active.filter((testCase) => isAutomated(testCase) && !ran(testCase)).map(ref),
      uncovered: library.capabilities
        .filter(({ name }) => !used.has(name))
        .map(({ name, title, domain }) => ({ capability: name, title, domain })),
    },
  };
}
