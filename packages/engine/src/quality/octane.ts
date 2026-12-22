import fs from 'node:fs';
import path from 'node:path';

import type { TestCaseDefinition } from '@comdirect-qa/cova-core/rules';
import {
  type OctaneClient,
  type OctaneResultRun,
  type OctaneResults,
  type OctaneStep,
  type OctaneTest,
  type OctaneTestInput,
  type OctaneTestKind,
  runIdentity,
  textToHtml,
} from '@comdirect-qa/cova-integrations';

import { type LibraryCase, octaneKindOf, renderTestCase, testCaseHash } from '../commands/library.js';
import { CliError } from '../output.js';
import { loadRules } from '../rules.js';
import type { ReportTest } from './results.js';

/**
 * Octane, the official record of every library case used in an acceptance (decision 0004):
 *
 * - "Publish to Octane" (COVA Studio, with the user's API key) creates or updates the Octane test of a case and writes
 *   `octane` and `octaneHash` back into its file – the change goes through a pull request like any other.
 * - `cova octane push` (Jenkins only) sends the results of the tests that name a case with `testCase()` to the
 *   automated Octane test of that case.
 *
 * A `manual` case becomes a manual test with its steps as script; `automated` and `both` become an automated test –
 * the results come from Jenkins – with the steps in the description.
 */

const NAME_LIMIT = 255;

/** The Octane test name of a case: `SAUCE-TC-0005 A customer can order a product`. */
export function octaneName(testCase: Pick<LibraryCase, 'id' | 'title'>): string {
  return `${testCase.id} ${testCase.title}`.slice(0, NAME_LIMIT);
}

/** The description text of a case in Octane. */
export function octaneDescription(
  project: string,
  testCase: LibraryCase,
  definition?: TestCaseDefinition,
): string {
  const list = (title: string, values: string[], numbered = false) =>
    values.length
      ? [title, ...values.map((value, index) => `${numbered ? `${index + 1}.` : '-'} ${value}`), '']
      : [];
  return [
    ...list('Preconditions:', testCase.preconditions),
    ...(octaneKindOf(testCase) === 'automated' ? list('Steps:', testCase.steps, true) : []),
    ...(octaneKindOf(testCase) === 'automated' ? list('Expected results:', testCase.expectedResults) : []),
    ...(definition?.sections ?? []).flatMap(({ key, heading, numbered }) =>
      list(`${heading}:`, testCase.sections?.[key] ?? [], numbered),
    ),
    ...list(
      'Automated by:',
      testCase.specs.map((spec) => (spec.test ? `${spec.file} – ${spec.test}` : spec.file)),
    ),
    `Source: projects/${project}/${testCase.file} (COVA test library, ${testCase.capability}). ` +
      'Change the case there – Octane is updated by "Publish to Octane".',
  ].join('\n');
}

/** The script of a manual case: its steps, then the expected results as validations. */
export function octaneSteps(testCase: LibraryCase): OctaneStep[] {
  return [
    ...testCase.steps.map((text) => ({ kind: 'step' as const, text })),
    ...testCase.expectedResults.map((text) => ({ kind: 'validation' as const, text })),
  ];
}

/** What is sent to Octane for a case. */
export function octaneInputOf(
  project: string,
  testCase: LibraryCase,
  definition?: TestCaseDefinition,
): { kind: OctaneTestKind; input: OctaneTestInput } {
  const kind = octaneKindOf(testCase);
  return {
    kind,
    input: {
      name: octaneName(testCase),
      description: textToHtml(octaneDescription(project, testCase, definition)),
      comment: `COVA ${testCase.id} (${testCase.hash})`,
      ...(kind === 'manual'
        ? { steps: octaneSteps(testCase) }
        : { component: project, package: testCase.capability, className: testCase.id }),
    },
  };
}

export interface PublishResult {
  id: string;
  created: boolean;
  /** The Octane test the case had before, of the other kind: Octane cannot change a manual into an automated test. */
  replaced?: string;
  url: string;
  /** The case file, relative to the project. */
  file: string;
}

/**
 * Creates or updates the Octane test of a reviewed case and writes `octane`, `octaneHash` and `status: published`
 * into its file. Draft and obsolete cases are refused: only a reviewed case becomes official. A case that was
 * automated since then gets a new, automated test; its manual test stays in Octane with its runs.
 */
export async function publishCase(
  octane: OctaneClient,
  projectRoot: string,
  project: string,
  testCase: LibraryCase,
): Promise<PublishResult> {
  if (testCase.status === 'draft' || testCase.status === 'obsolete') {
    throw new CliError(
      `${testCase.id} is ${testCase.status} – only a reviewed case goes to Octane (status: reviewed, merged by a pull request).`,
    );
  }
  const definition = loadRules(projectRoot).testCase;
  const { kind, input } = octaneInputOf(project, testCase, definition);
  const current = testCase.octane ? await octane.getTest(testCase.octane) : undefined;
  const test: OctaneTest =
    current?.kind === kind
      ? await octane.updateTest(current.id, input)
      : await octane.createTest(kind, input);
  const file = path.join(projectRoot, testCase.file);
  fs.writeFileSync(
    file,
    renderTestCase(
      {
        ...testCase,
        octane: test.id,
        octaneHash: testCaseHash(testCase),
        octaneKind: kind,
        status: 'published',
      },
      definition,
    ),
  );
  return {
    id: test.id,
    created: test.id !== current?.id,
    ...(current && test.id !== current.id ? { replaced: current.id } : {}),
    url: test.url,
    file: testCase.file,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// results from Jenkins

export interface PushPlan {
  runs: OctaneResultRun[];
  /** Case id → Octane test id of the runs. */
  cases: Array<{ id: string; octane: string; status: OctaneResultRun['status'] }>;
  /** Tests or cases whose result is not sent, with the reason. */
  skipped: string[];
}

const OCTANE_STATUS = { passed: 'Passed', flaky: 'Passed', failed: 'Failed', skipped: 'Skipped' } as const;
const RANK = { Failed: 2, Passed: 1, Skipped: 0 } as const;

/**
 * The Octane runs of a report: one per case – the worst result of its tests over all browsers – matched to the
 * automated Octane test of the case through that test's identity (component, package, class, name).
 */
export function pushPlan(
  tests: ReportTest[],
  cases: Map<string, LibraryCase>,
  octaneTests: Map<string, OctaneTest>,
  options: { reportUrl?: string } = {},
): PushPlan {
  const byCase = new Map<string, ReportTest[]>();
  const skipped: string[] = [];
  for (const test of tests) {
    if (test.caseIds.length === 0) {
      continue;
    }
    for (const id of test.caseIds) {
      byCase.set(id, [...(byCase.get(id) ?? []), test]);
    }
  }
  const plan: PushPlan = { runs: [], cases: [], skipped };
  for (const [id, results] of [...byCase].sort(([a], [b]) => a.localeCompare(b))) {
    const testCase = cases.get(id);
    if (!testCase) {
      skipped.push(`${id}: not in the test library`);
      continue;
    }
    if (!testCase.octane) {
      skipped.push(`${id}: not published to Octane`);
      continue;
    }
    const octaneTest = octaneTests.get(testCase.octane);
    if (!octaneTest) {
      skipped.push(`${id}: Octane test ${testCase.octane} not found`);
      continue;
    }
    if (octaneTest.kind !== 'automated') {
      skipped.push(`${id}: Octane test ${testCase.octane} is a manual test`);
      continue;
    }
    const status = results
      .map((result) => OCTANE_STATUS[result.status])
      .reduce((worst, next) => (RANK[next] > RANK[worst] ? next : worst));
    const failed = results.find((result) => result.status === 'failed');
    const started = results
      .map((result) => result.started)
      .filter((date): date is Date => Boolean(date))
      .sort((a, b) => a.getTime() - b.getTime())[0];
    plan.runs.push({
      ...runIdentity(octaneTest),
      status,
      durationMs: results.reduce((sum, result) => sum + result.durationMs, 0),
      ...(started ? { started } : {}),
      ...(failed?.error
        ? { error: { message: failed.error.split('\n')[0]!.slice(0, 500), details: failed.error } }
        : {}),
      ...(options.reportUrl ? { externalReportUrl: options.reportUrl } : {}),
    });
    plan.cases.push({ id, octane: testCase.octane, status });
  }
  return plan;
}

/** The results document of a push. */
export function pushResults(
  plan: PushPlan,
  options: { release?: string; stage: string; project: string },
): OctaneResults {
  return {
    runs: plan.runs,
    ...(options.release ? { release: options.release } : {}),
    environment: { Stage: options.stage },
    applicationModules: [],
  };
}
