import crypto from 'node:crypto';

import {
  CASE_KINDS,
  CASE_PRIORITIES,
  CASE_STATUSES,
  type CaseKind,
  type CasePriority,
  type CaseStatus,
  type CaseSubject,
  checkDefinition,
  parseGherkin,
  type ResolvedRules,
  resolveRules,
  runRules,
  type StandardRuleId,
  TEST_CASE_FIELDS,
  type TestCaseDefinition,
} from '@comdirect-qa/cova-core/rules';

import {
  frontMatterList,
  frontMatterText,
  parseFrontMatter,
  type QaProblem,
} from '../commands/frontMatter.js';

/** One test case file of the library: its fields, sections, rules and hash. Pure functions on its text. */

export const TEST_CASE_TYPE = 'test-case';
export const TEST_CASE_STATUSES = CASE_STATUSES;
export const TEST_CASE_KINDS = CASE_KINDS;
export const TEST_CASE_PRIORITIES = CASE_PRIORITIES;
/** The same form as `testCase()` of `@comdirect-qa/cova-core` accepts. */
export const TEST_CASE_ID = /^([A-Z][A-Z0-9]*)-TC-(\d{4,})$/;
export const PREFIX = /^[A-Z][A-Z0-9]*$/;
export const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type TestCaseStatus = CaseStatus;
export type TestCaseKind = CaseKind;
export type TestCasePriority = CasePriority;

/** The rules without any `cova.rules.ts`. */
const STANDARD = resolveRules();

/** `spec/web/shop/cart/cart.spec.ts#lets a customer …`: a spec file of the project and, optionally, the title of a test in it. */
export interface SpecLink {
  file: string;
  test?: string;
}

/** The content of a case that goes to Octane – what {@link testCaseHash} covers. */
export interface TestCaseContent {
  title: string;
  priority: string;
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
  gherkin?: string;
  /** The project's own sections (`testCase.sections` in `cova.rules.ts`), by key. */
  sections?: Record<string, string[]>;
}

/** The two kinds of tests in Octane. */
export type OctaneKind = 'manual' | 'automated';

/** `automated` and `both` are automated tests in Octane: their results come from Jenkins. */
export const octaneKindOf = (testCase: { kind: CaseKind }): OctaneKind =>
  testCase.kind === 'manual' ? 'manual' : 'automated';

export interface TestCase extends TestCaseContent {
  id: string;
  capability: string;
  kind: TestCaseKind;
  priority: TestCasePriority;
  regression: boolean;
  status: TestCaseStatus;
  specs: SpecLink[];
  octane?: string;
  octaneHash?: string;
  /** What the case is in Octane: a manual or an automated test. Octane cannot change one into the other. */
  octaneKind?: OctaneKind;
  /** Free-form extra tags and Jira keys, e.g. for a case that was born from a ticket. */
  tags: string[];
  jira: string[];
  /** The project's own front matter fields (`testCase.fields` in `cova.rules.ts`). */
  fields?: Record<string, string | string[]>;
}

/** Whether a published case was automated (or no longer is) since then, so its test in Octane is of the wrong kind. */
export const kindChanged = (testCase: Pick<TestCase, 'octane' | 'octaneKind' | 'kind'>): boolean =>
  Boolean(testCase.octane && testCase.octaneKind && testCase.octaneKind !== octaneKindOf(testCase));

/** The next free id after the highest existing one with this prefix, e.g. `SAUCE-TC-0006`. Numbers are never reused. */
export function nextTestCaseId(prefix: string, existing: Iterable<string>): string {
  if (!PREFIX.test(prefix)) {
    throw new TypeError(`id prefix "${prefix}" must be upper-case letters and digits, e.g. SAUCE`);
  }
  let highest = 0;
  for (const id of existing) {
    const match = TEST_CASE_ID.exec(id);
    if (match && match[1] === prefix) {
      highest = Math.max(highest, Number(match[2]));
    }
  }
  return `${prefix}-TC-${String(highest + 1).padStart(4, '0')}`;
}

/** `spec/web/shop/cart/cart.spec.ts#lets a customer …` → file and test title. */
export function parseSpecLink(link: string): SpecLink {
  const hash = link.indexOf('#');
  if (hash < 0) {
    return { file: link.trim() };
  }
  const test = link.slice(hash + 1).trim();
  return { file: link.slice(0, hash).trim(), ...(test ? { test } : {}) };
}

export const formatSpecLink = (link: SpecLink): string =>
  link.test ? `${link.file}#${link.test}` : link.file;

/** Items of a Markdown section: list entries (`-`, `*`, `1.`); a line below an entry continues it. */
function items(section: string): string[] {
  const result: string[] = [];
  for (const line of section.split(/\r?\n/)) {
    const entry = /^\s*(?:[-*]|\d+[.)])\s+(.*)$/.exec(line);
    if (entry) {
      result.push(entry[1]!.trim());
    } else if (line.trim() && result.length > 0) {
      result[result.length - 1] = `${result.at(-1)} ${line.trim()}`;
    } else if (line.trim()) {
      result.push(line.trim());
    }
  }
  return result;
}

type TestCaseBody = Pick<
  TestCaseContent,
  'preconditions' | 'steps' | 'expectedResults' | 'gherkin' | 'sections'
>;

/** The sections of a case body: `## Preconditions`, `## Steps` …, as the definition of the project names them. */
export function parseTestCaseBody(
  body: string,
  definition: TestCaseDefinition = STANDARD.testCase,
): TestCaseBody {
  const result: TestCaseBody = { preconditions: [], steps: [], expectedResults: [] };
  const keyOf = new Map(
    definition.sections.flatMap(({ key, heading, aliases }) =>
      [heading, ...aliases].map((text) => [text.toLowerCase(), key] as const),
    ),
  );
  const parts = body.split(/^##[ \t]+(.+?)[ \t]*$/m);
  for (let index = 1; index < parts.length; index += 2) {
    const key = keyOf.get(parts[index]!.toLowerCase());
    const content = parts[index + 1] ?? '';
    if (key === 'gherkin') {
      const fenced = /```[\w-]*\r?\n([\s\S]*?)\r?\n```/.exec(content);
      const gherkin = (fenced ? fenced[1]! : content).trim();
      if (gherkin) {
        result.gherkin = gherkin;
      }
    } else if (key === 'preconditions' || key === 'steps' || key === 'expectedResults') {
      result[key] = items(content);
    } else if (key) {
      const values = items(content);
      if (values.length > 0) {
        result.sections = { ...result.sections, [key]: values };
      }
    }
  }
  return result;
}

/**
 * Content hash of a case – what is published to Octane: title, priority, preconditions, steps, expected results and
 * Gherkin, and the project's own sections if there are any. Whitespace differences do not count. 16 hex characters.
 */
export function testCaseHash(content: TestCaseContent): string {
  const normal = (value: string) => value.replace(/\s+/g, ' ').trim();
  const own = Object.entries(content.sections ?? {})
    .filter(([, values]) => values.length > 0)
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, values]) => [key, ...values.map(normal)]);
  const canonical = JSON.stringify([
    normal(content.title),
    content.priority,
    content.preconditions.map(normal),
    content.steps.map(normal),
    content.expectedResults.map(normal),
    normal(content.gherkin ?? ''),
    // only then, so the hashes of cases without own sections stay as they are
    ...(own.length > 0 ? [own] : []),
  ]);
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

const oneOf = <T extends string>(values: readonly T[], value: string | undefined): value is T =>
  value !== undefined && (values as readonly string[]).includes(value);

/**
 * A test case file: its fields and what is wrong with them on their own (messages without file name). Checks that
 * need other files – folder, unique id, capabilities, spec files – are in {@link scanLibrary}. What COVA needs to
 * work with a case is always checked; everything else comes from the rules of the project (`cova.rules.ts`).
 */
export function parseTestCase(
  text: string,
  rules: ResolvedRules = STANDARD,
): {
  testCase?: TestCase;
  problems: Array<Omit<QaProblem, 'file'>>;
} {
  const problems: Array<Omit<QaProblem, 'file'>> = [];
  const error = (message: string) => problems.push({ level: 'error', message });
  const parsed = parseFrontMatter(text);
  if (!parsed) {
    error('has no front matter (--- type: test-case … ---)');
    return { problems };
  }
  const { data, body } = parsed;
  const field = (key: string) => frontMatterText(data, key);
  const ownFields = rules.testCase.fields.map(({ key }) => key);
  for (const key of Object.keys(data)) {
    if (!TEST_CASE_FIELDS.includes(key) && !ownFields.includes(key)) {
      error(`front matter: unknown field "${key}"`);
    }
  }
  if (field('type') !== TEST_CASE_TYPE) {
    error(`front matter: type must be "${TEST_CASE_TYPE}"`);
  }
  const id = field('id') ?? '';
  if (!TEST_CASE_ID.test(id)) {
    error('front matter: id must look like SAUCE-TC-0001 (<PREFIX>-TC-<number>)');
  }
  const title = field('title') ?? '';
  if (!title) {
    error('front matter: title is missing');
  }
  const capability = field('capability') ?? '';
  if (!KEBAB.test(capability)) {
    error('front matter: capability must be kebab-case, as in src/screenplay/<domain>/<capability>');
  }
  const kind = field('kind');
  if (!oneOf(TEST_CASE_KINDS, kind)) {
    error(`front matter: kind must be one of ${TEST_CASE_KINDS.join(', ')}`);
  }
  const priority = field('priority');
  if (!oneOf(TEST_CASE_PRIORITIES, priority)) {
    error(`front matter: priority must be one of ${TEST_CASE_PRIORITIES.join(', ')}`);
  }
  const regression = field('regression');
  if (regression !== 'true' && regression !== 'false') {
    error('front matter: regression must be true or false');
  }
  const status = field('status');
  if (!oneOf(TEST_CASE_STATUSES, status)) {
    error(`front matter: status must be one of ${TEST_CASE_STATUSES.join(', ')}`);
  }
  const octane = field('octane');
  if (octane !== undefined && !/^\d+$/.test(octane)) {
    error('front matter: octane must be the numeric id of the Octane test');
  }
  const octaneHash = field('octaneHash');
  if (octaneHash !== undefined && !/^[0-9a-f]{16}$/.test(octaneHash)) {
    error('front matter: octaneHash must be the 16-character content hash written by the publish to Octane');
  }
  const octaneKind = field('octaneKind');
  if (octaneKind !== undefined && octaneKind !== 'manual' && octaneKind !== 'automated') {
    error('front matter: octaneKind must be manual or automated, as written by the publish to Octane');
  }
  const specs = frontMatterList(data, 'specs').map(parseSpecLink);
  for (const spec of specs) {
    if (!/^spec\/.+\.spec\.ts$/.test(spec.file)) {
      error(
        `front matter: spec ${formatSpecLink(spec)} must be spec/<kind>/<domain>/<capability>/<name>.spec.ts[#<test title>]`,
      );
    }
  }
  if (problems.length > 0) {
    // the fields themselves are wrong: the rules would only repeat it
    return { problems };
  }
  const fields = Object.fromEntries(
    ownFields.flatMap((key) => {
      const value = data[key];
      return value === undefined || value.length === 0 ? [] : [[key, value]];
    }),
  );
  const testCase: TestCase = {
    id,
    title,
    capability,
    kind: kind as TestCaseKind,
    priority: priority as TestCasePriority,
    regression: regression === 'true',
    status: status as TestCaseStatus,
    specs,
    ...(octane ? { octane } : {}),
    ...(octaneHash ? { octaneHash } : {}),
    ...(octaneKind ? { octaneKind: octaneKind as OctaneKind } : {}),
    tags: frontMatterList(data, 'tags'),
    jira: frontMatterList(data, 'jira'),
    ...(Object.keys(fields).length > 0 ? { fields } : {}),
    ...parseTestCaseBody(body, rules.testCase),
  };
  problems.push(...checkTestCase(testCase, rules));
  return problems.some((problem) => problem.level === 'error') ? { problems } : { testCase, problems };
}

/** What the definition and the rules of a project say about a case. */
function checkTestCase(testCase: TestCase, rules: ResolvedRules): Array<Omit<QaProblem, 'file'>> {
  const subject: CaseSubject = testCase;
  return [
    ...checkDefinition(subject, rules.testCase).map((message) => ({ level: 'error' as const, message })),
    ...runRules(rules, 'case', subject),
    ...(testCase.gherkin ? runRules(rules, 'gherkin', parseGherkin(testCase.gherkin, subject)) : []),
    ...publishProblems(testCase, rules),
  ];
}

/** Whether the case still is what Octane has. */
function publishProblems(testCase: TestCase, rules: ResolvedRules): Array<Omit<QaProblem, 'file'>> {
  if (testCase.octane && !testCase.octaneHash) {
    return ruled(
      rules,
      'library/published-hash',
      'octane id without octaneHash – publish it again to record the content hash',
    );
  }
  if (kindChanged(testCase)) {
    return ruled(
      rules,
      'library/changed-since-publish',
      `is ${octaneKindOf(testCase)} now, but Octane test ${testCase.octane} is ${testCase.octaneKind} – publish it again to get ${octaneKindOf(testCase) === 'automated' ? 'an automated' : 'a manual'} test`,
    );
  }
  const hash = testCaseHash(testCase);
  return testCase.octaneHash && testCase.octaneHash !== hash
    ? ruled(
        rules,
        'library/changed-since-publish',
        `changed since the last publish to Octane (hash ${hash}, Octane ${testCase.octaneHash}) – publish it again`,
      )
    : [];
}

/** A finding of a rule COVA checks itself, at the level the project gave it. */
export function ruled(
  rules: ResolvedRules,
  rule: StandardRuleId,
  message: string,
): Array<Omit<QaProblem, 'file'>> {
  const level = rules.rules.get(rule)!.level;
  return level === 'off' ? [] : [{ level, rule, message }];
}

const yamlValue = (value: string) =>
  /^[\w./@-][\w ./@()'-]*$/.test(value) && !/^(true|false|null|\d+)$/i.test(value) && !value.endsWith(' ')
    ? value
    : value.includes("'")
      ? `"${value}"`
      : `'${value}'`;

/** A test case file from its fields – for "new case" and "publish to Octane" (writes `octane`, `octaneHash`). */
export function renderTestCase(
  testCase: TestCase,
  definition: TestCaseDefinition = STANDARD.testCase,
): string {
  const lines = [
    '---',
    `type: ${TEST_CASE_TYPE}`,
    `id: ${testCase.id}`,
    `title: ${yamlValue(testCase.title)}`,
    `capability: ${testCase.capability}`,
    `kind: ${testCase.kind}`,
    `priority: ${testCase.priority}`,
    `regression: ${testCase.regression}`,
    ...(testCase.octane ? [`octane: ${testCase.octane}`] : []),
    ...(testCase.octaneHash ? [`octaneHash: ${testCase.octaneHash}`] : []),
    ...(testCase.octaneKind ? [`octaneKind: ${testCase.octaneKind}`] : []),
    testCase.specs.length === 0 ? 'specs: []' : 'specs:',
    ...testCase.specs.map((spec) => `  - ${yamlValue(formatSpecLink(spec))}`),
    ...(testCase.tags.length > 0 ? [`tags: [${testCase.tags.map(yamlValue).join(', ')}]`] : []),
    ...(testCase.jira.length > 0 ? [`jira: [${testCase.jira.map(yamlValue).join(', ')}]`] : []),
    ...definition.fields.flatMap(({ key }) => {
      const value = testCase.fields?.[key];
      return value === undefined || value.length === 0
        ? []
        : [`${key}: ${Array.isArray(value) ? `[${value.map(yamlValue).join(', ')}]` : yamlValue(value)}`];
    }),
    `status: ${testCase.status}`,
    '---',
    '',
    `# ${testCase.title}`,
    '',
  ];
  const section = (heading: string, values: string[], numbered = false) => {
    lines.push(`## ${heading}`, '');
    if (values.length > 0) {
      lines.push(...values.map((value, index) => `${numbered ? `${index + 1}.` : '-'} ${value}`), '');
    }
  };
  for (const { key, heading, numbered } of definition.sections) {
    if (key === 'gherkin') {
      if (testCase.gherkin) {
        lines.push(`## ${heading}`, '', '```gherkin', testCase.gherkin, '```', '');
      }
    } else if (key === 'preconditions' || key === 'steps' || key === 'expectedResults') {
      section(heading, testCase[key], numbered);
    } else if (testCase.sections?.[key]?.length) {
      section(heading, testCase.sections[key], numbered);
    }
  }
  return lines.join('\n');
}
