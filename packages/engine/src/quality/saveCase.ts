import fs from 'node:fs';
import path from 'node:path';

import {
  LIBRARY_DIR,
  nextTestCaseId,
  parseSpecLink,
  parseTestCase,
  renderTestCase,
  scanLibrary,
  TEST_CASE_KINDS,
  TEST_CASE_PRIORITIES,
  TEST_CASE_STATUSES,
  type TestCase,
} from '../commands/library.js';
import { CliError } from '../output.js';
import { loadRules } from '../rules.js';

/** The fields of a library case as somebody typed them, not checked yet. */
export interface CaseDraft {
  /** The case to change; without it a new case gets the next free id. */
  id?: string;
  title: string;
  capability: string;
  kind: string;
  priority: string;
  regression: boolean;
  status: string;
  /** `spec/web/shop/cart/cart.spec.ts#<test title>` */
  specs: string[];
  tags: string[];
  jira: string[];
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
  gherkin?: string;
  /** The project's own fields and sections; left out: a changed case keeps what it has. */
  fields?: Record<string, string | string[]>;
  sections?: Record<string, string[]>;
}

/** Why a case was not saved: the project has no library, the id is not in it, or a field is wrong. */
export type SaveCaseFailure = 'no-library' | 'unknown-case' | 'invalid';

export class SaveCaseError extends CliError {
  constructor(
    readonly reason: SaveCaseFailure,
    message: string,
  ) {
    super(message);
  }
}

function oneOf<T extends string>(values: readonly T[], value: string, field: string): T {
  if (!(values as readonly string[]).includes(value)) {
    throw new SaveCaseError('invalid', `${field} must be one of ${values.join(', ')}.`);
  }
  return value as T;
}

/**
 * Writes a new or changed case to `qa/library/<domain>/<capability>/<ID>.md` – a changed capability moves the file. Only a
 * file that `cova qa check` accepts is written; `octane`, `octaneHash` and the status `published` come from
 * "Publish to Octane", never from a draft.
 */
export function saveCase(
  project: { name: string; root: string },
  draft: CaseDraft,
): { id: string; file: string } {
  const library = scanLibrary(project.root, project.name);
  if (!library.exists) {
    throw new SaveCaseError(
      'no-library',
      `${project.name} has no test library (qa/library/capabilities.yml).`,
    );
  }
  const existing = draft.id ? library.cases.find((testCase) => testCase.id === draft.id) : undefined;
  if (draft.id && !existing) {
    throw new SaveCaseError('unknown-case', `${draft.id} is not in the library of ${project.name}.`);
  }
  const capability = library.capabilities.find((entry) => entry.name === draft.capability);
  if (!capability) {
    throw new SaveCaseError(
      'invalid',
      `Unknown capability "${draft.capability}" – add it to capabilities.yml or its catalog first.`,
    );
  }
  const status = oneOf(TEST_CASE_STATUSES, draft.status, 'status');
  if (status === 'published' && !existing?.octane) {
    throw new SaveCaseError('invalid', 'A case becomes published by "Publish to Octane", not by hand.');
  }
  const { gherkin } = draft;
  const fields = draft.fields ?? existing?.fields;
  const sections = draft.sections ?? existing?.sections;
  const testCase: TestCase = {
    id:
      existing?.id ??
      nextTestCaseId(
        library.prefix,
        library.cases.map((entry) => entry.id),
      ),
    title: draft.title,
    capability: draft.capability,
    kind: oneOf(TEST_CASE_KINDS, draft.kind, 'kind'),
    priority: oneOf(TEST_CASE_PRIORITIES, draft.priority, 'priority'),
    regression: draft.regression,
    status,
    specs: draft.specs.map(parseSpecLink),
    ...(existing?.octane ? { octane: existing.octane } : {}),
    ...(existing?.octaneHash ? { octaneHash: existing.octaneHash } : {}),
    ...(existing?.octaneKind ? { octaneKind: existing.octaneKind } : {}),
    tags: draft.tags,
    jira: draft.jira,
    preconditions: draft.preconditions,
    steps: draft.steps,
    expectedResults: draft.expectedResults,
    ...(gherkin ? { gherkin } : {}),
    ...(fields ? { fields } : {}),
    ...(sections ? { sections } : {}),
  };
  const rules = loadRules(project.root);
  const text = renderTestCase(testCase, rules.testCase);
  const errors = parseTestCase(text, rules).problems.filter((problem) => problem.level === 'error');
  if (errors.length) {
    throw new SaveCaseError('invalid', errors.map((problem) => problem.message).join('; '));
  }
  const relative = path.posix.join(
    'qa',
    LIBRARY_DIR,
    capability.domain,
    capability.name,
    `${testCase.id}.md`,
  );
  const file = path.join(project.root, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
  if (existing && existing.file !== relative) {
    fs.rmSync(path.join(project.root, existing.file), { force: true });
  }
  return { id: testCase.id, file: relative };
}
