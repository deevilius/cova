import { CASE_KINDS, CASE_PRIORITIES, CASE_STATUSES } from './model';
import type { CaseKind, CasePriority, CaseStatus, CaseSubject } from './model';

/** `true`: always; a list: only in these statuses, e.g. `['reviewed', 'published']`. */
export type Required = boolean | CaseStatus[];

/** A front matter field a project adds to its test cases. */
export interface FieldDefinition {
  /** Name in COVA Studio; default: the key. */
  label?: string;
  /** What belongs into it – shown in Studio and given to the AI assistant. */
  description?: string;
  required?: Required;
  /** A list (`[a, b]`) instead of one value. */
  list?: boolean;
  /** The allowed values. */
  values?: string[];
  /** The form of a value, e.g. `/^FA-\d+$/`. */
  pattern?: RegExp;
}

/** A section of the body (`## <heading>`) with one entry per line. */
export interface SectionDefinition {
  /** The heading COVA writes; default for the project's own sections: the key. */
  heading?: string;
  /** Other headings that are read as this section. */
  aliases?: string[];
  /** Numbered entries (`1.`) instead of `-`. */
  numbered?: boolean;
  /** What belongs into it – shown in Studio and given to the AI assistant. */
  description?: string;
  required?: Required;
}

/** What a test case looks like. */
export interface TestCaseInput {
  /** The kinds a project uses; default: manual, automated, both. */
  kinds?: CaseKind[];
  /** The priorities a project uses; default: low, medium, high, critical. */
  priorities?: CasePriority[];
  /** Additional front matter fields. */
  fields?: Record<string, FieldDefinition>;
  /**
   * The built-in sections `preconditions`, `steps`, `expectedResults` and `gherkin` (heading, required …) and
   * additional ones, which stand between the expected results and the Gherkin.
   */
  sections?: Record<string, SectionDefinition>;
}

export interface TestCaseSection extends SectionDefinition {
  key: string;
  heading: string;
  aliases: string[];
}

export interface TestCaseField extends FieldDefinition {
  key: string;
}

/** The definition of a test case with every default filled in. */
export interface TestCaseDefinition {
  kinds: CaseKind[];
  priorities: CasePriority[];
  fields: TestCaseField[];
  /** In the order they are written; `gherkin` is the last one. */
  sections: TestCaseSection[];
}

export const BUILT_IN_SECTIONS = ['preconditions', 'steps', 'expectedResults', 'gherkin'] as const;

const SECTION_DEFAULTS: Record<string, SectionDefinition & { heading: string; aliases: string[] }> = {
  preconditions: { heading: 'Preconditions', aliases: ['Precondition'] },
  steps: { heading: 'Steps', aliases: [], numbered: true },
  expectedResults: { heading: 'Expected results', aliases: ['Expected result'] },
  gherkin: { heading: 'Gherkin', aliases: [] },
};

/** The front matter fields every test case has; COVA itself works with them. */
export const TEST_CASE_FIELDS = [
  'type',
  'id',
  'title',
  'capability',
  'kind',
  'priority',
  'regression',
  'octane',
  'octaneHash',
  'octaneKind',
  'specs',
  'status',
  'tags',
  'jira',
  'created',
];

const KEY = /^[A-Za-z][\w-]*$/;

function subset<T extends string>(
  name: string,
  values: T[] | undefined,
  all: readonly T[],
  errors: string[],
): T[] {
  if (values === undefined) {
    return [...all];
  }
  const unknown = values.filter((value) => !all.includes(value));
  if (unknown.length > 0 || values.length === 0) {
    errors.push(`testCase.${name} must be some of ${all.join(', ')}`);
  }
  return all.filter((value) => values.includes(value));
}

function checkRequired(name: string, required: Required | undefined, errors: string[]): void {
  if (Array.isArray(required) && required.some((status) => !CASE_STATUSES.includes(status))) {
    errors.push(`${name}.required must be true, false or some of ${CASE_STATUSES.join(', ')}`);
  }
}

/** Puts the inputs on top of each other – later ones win, field by field – and fills in the defaults. */
export function defineTestCase(inputs: TestCaseInput[], errors: string[]): TestCaseDefinition {
  const fields: Record<string, FieldDefinition> = {};
  const sections: Record<string, SectionDefinition> = { ...SECTION_DEFAULTS };
  let kinds: CaseKind[] | undefined;
  let priorities: CasePriority[] | undefined;
  for (const input of inputs) {
    kinds = input.kinds ?? kinds;
    priorities = input.priorities ?? priorities;
    for (const [key, field] of Object.entries(input.fields ?? {})) {
      fields[key] = { ...fields[key], ...field };
    }
    for (const [key, section] of Object.entries(input.sections ?? {})) {
      const aliases = [
        ...(sections[key]?.aliases ?? []),
        // files with the former heading stay readable
        ...(sections[key]?.heading ? [sections[key].heading] : []),
        ...(section.aliases ?? []),
      ];
      sections[key] = { ...sections[key], ...section, aliases };
    }
  }
  for (const [key, field] of Object.entries(fields)) {
    const name = `testCase.fields.${key}`;
    if (!KEY.test(key)) {
      errors.push(`${name}: a field name starts with a letter and has letters, digits, "-" and "_"`);
    } else if (TEST_CASE_FIELDS.includes(key)) {
      errors.push(`${name}: every test case has this field already`);
    }
    checkRequired(name, field.required, errors);
  }
  const headings = new Map<string, string>();
  const builtIn = BUILT_IN_SECTIONS as readonly string[];
  const order = [
    ...builtIn.slice(0, -1),
    ...Object.keys(sections).filter((key) => !builtIn.includes(key)),
    'gherkin',
  ];
  const allSections = order.map((key): TestCaseSection => {
    const section = sections[key]!;
    const heading = section.heading ?? key;
    const aliases = [...new Set(section.aliases ?? [])].filter((alias) => alias !== heading);
    checkRequired(`testCase.sections.${key}`, section.required, errors);
    for (const text of [heading, ...aliases]) {
      const other = headings.get(text.toLowerCase());
      if (other && other !== key) {
        errors.push(`testCase.sections.${key}: the heading "${text}" belongs to ${other} already`);
      }
      headings.set(text.toLowerCase(), key);
    }
    return { ...section, key, heading, aliases };
  });
  return {
    kinds: subset('kinds', kinds, CASE_KINDS, errors),
    priorities: subset('priorities', priorities, CASE_PRIORITIES, errors),
    fields: Object.entries(fields).map(([key, field]) => ({ ...field, key })),
    sections: allSections,
  };
}

const isRequired = (required: Required | undefined, status: CaseStatus) =>
  Array.isArray(required) ? required.includes(status) : required === true;

const when = (required: Required | undefined) =>
  Array.isArray(required) ? `required when ${required.join(' or ')}` : required ? 'required' : 'optional';

/** What a test case misses or has wrong, measured against the definition. */
export function checkDefinition(testCase: CaseSubject, definition: TestCaseDefinition): string[] {
  const problems: string[] = [];
  if (!definition.kinds.includes(testCase.kind)) {
    problems.push(`front matter: kind must be one of ${definition.kinds.join(', ')}`);
  }
  if (!definition.priorities.includes(testCase.priority)) {
    problems.push(`front matter: priority must be one of ${definition.priorities.join(', ')}`);
  }
  for (const { key, required, values, pattern, list } of definition.fields) {
    const value = testCase.fields?.[key];
    if (value === undefined || value.length === 0) {
      if (isRequired(required, testCase.status)) {
        problems.push(`front matter: ${key} is missing`);
      }
      continue;
    }
    if (Array.isArray(value) && !list) {
      problems.push(`front matter: ${key} must be one value, not a list`);
      continue;
    }
    for (const entry of [value].flat()) {
      if (values && !values.includes(entry)) {
        problems.push(`front matter: ${key} must be one of ${values.join(', ')}, not "${entry}"`);
      } else if (pattern && entry.search(pattern) < 0) {
        problems.push(`front matter: ${key} "${entry}" must match ${pattern}`);
      }
    }
  }
  for (const { key, heading, required } of definition.sections) {
    const content = (BUILT_IN_SECTIONS as readonly string[]).includes(key)
      ? testCase[key as (typeof BUILT_IN_SECTIONS)[number]]
      : testCase.sections?.[key];
    if (!content?.length && isRequired(required, testCase.status)) {
      problems.push(`needs ## ${heading}`);
    }
  }
  return problems;
}

/** The definition in sentences: what differs from the standard test case of docs/guide/test-library.md. */
export function describeDefinition(definition: TestCaseDefinition): string[] {
  const lines: string[] = [];
  if (definition.kinds.length < CASE_KINDS.length) {
    lines.push(`kind is one of ${definition.kinds.join(', ')}.`);
  }
  if (definition.priorities.length < CASE_PRIORITIES.length) {
    lines.push(`priority is one of ${definition.priorities.join(', ')}.`);
  }
  for (const { key, description, required, values, pattern, list } of definition.fields) {
    lines.push(
      `Front matter field "${key}" (${[
        when(required),
        ...(list ? ['a list'] : []),
        ...(values ? [`one of ${values.join(', ')}`] : []),
        ...(pattern ? [`matches ${pattern}`] : []),
      ].join('; ')})${description ? `: ${description}` : ''}`,
    );
  }
  for (const section of definition.sections) {
    const standard = SECTION_DEFAULTS[section.key];
    if (
      !standard ||
      standard.heading !== section.heading ||
      section.required ||
      section.description ||
      Boolean(standard.numbered) !== Boolean(section.numbered)
    ) {
      lines.push(
        `Section "## ${section.heading}"${standard && standard.heading !== section.heading ? ` instead of "## ${standard.heading}"` : ''} ` +
          `(${[
            when(section.required),
            ...(section.key === 'gherkin' ? [] : [section.numbered ? 'numbered' : 'one entry per line']),
          ].join('; ')})${section.description ? `: ${section.description}` : ''}`,
      );
    }
  }
  return lines;
}
