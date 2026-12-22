import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  frontMatterList,
  frontMatterText,
  parseFrontMatter,
  parseSimpleYaml,
  type QaProblem,
  type YamlMap,
  type YamlValue,
} from './frontMatter.js';

/**
 * The test library of a project (docs/decisions/0004-test-library-in-git-octane-as-record.md): reusable regression
 * cases by business capability, manual and automated, reviewed in Git and published to Octane.
 *
 * ```text
 * qa/library/capabilities.yml               id prefix, capability → Jira components/labels, Confluence pages
 * qa/library/<capability>/<PREFIX>-TC-<n>.md one test case
 * ```
 *
 * The string functions (`parse…`, `validate…`, `render…`, `nextTestCaseId`, `testCaseHash`) are pure and shared by
 * `cova qa check / index` and the COVA Studio server; `scanLibrary` reads the files of one project.
 */

export const LIBRARY_DIR = 'library';
export const CAPABILITIES_FILE = 'capabilities.yml';
export const TEST_CASE_TYPE = 'test-case';
export const TEST_CASE_STATUSES = ['draft', 'reviewed', 'published', 'obsolete'] as const;
export const TEST_CASE_KINDS = ['manual', 'automated', 'both'] as const;
export const TEST_CASE_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
/** The same form as `testCase()` of `@comdirect-qa/cova-core` accepts. */
export const TEST_CASE_ID = /^([A-Z][A-Z0-9]*)-TC-(\d{4,})$/;
const PREFIX = /^[A-Z][A-Z0-9]*$/;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const KNOWN_FIELDS = new Set([
  'type',
  'id',
  'title',
  'capability',
  'kind',
  'priority',
  'regression',
  'octane',
  'octaneHash',
  'specs',
  'status',
  'tags',
  'jira',
  'created',
]);

export type TestCaseStatus = (typeof TEST_CASE_STATUSES)[number];
export type TestCaseKind = (typeof TEST_CASE_KINDS)[number];
export type TestCasePriority = (typeof TEST_CASE_PRIORITIES)[number];

/** `spec/web/cart.spec.ts#lets a customer …`: a spec file of the project and, optionally, the title of a test in it. */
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
}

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
  /** Free-form extra tags and Jira keys, e.g. for a case that was born from a ticket. */
  tags: string[];
  jira: string[];
}

/** One capability of `capabilities.yml`. */
export interface Capability {
  name: string;
  title: string;
  jira: { components: string[]; labels: string[] };
  /** Confluence page ids of the business requirements. */
  confluence: string[];
}

export interface Capabilities {
  /** Prefix of the case ids, e.g. `SAUCE` for `SAUCE-TC-0001`. */
  prefix?: string;
  capabilities: Capability[];
}

/** A test case file of a project, read by {@link scanLibrary}. */
export interface LibraryCase extends TestCase {
  /** Relative to the project, forward slashes. */
  file: string;
  /** Content hash of the file now – differs from `octaneHash` when the case changed since its last publish. */
  hash: string;
}

/** Whether a published case changed since its last publish to Octane. */
export const changedSincePublish = (testCase: Pick<LibraryCase, 'octane' | 'octaneHash' | 'hash'>): boolean =>
  Boolean(testCase.octane && testCase.octaneHash && testCase.octaneHash !== testCase.hash);

export interface LibraryScan {
  /** Whether `qa/library/` exists. */
  exists: boolean;
  prefix: string;
  capabilities: Capability[];
  cases: LibraryCase[];
  problems: QaProblem[];
}

// ---------------------------------------------------------------------------------------------------------------
// ids

/** Default id prefix of a project without `prefix:` in `capabilities.yml`: its name, upper case, at most 8 letters. */
export function defaultPrefix(project: string): string {
  const letters = project.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const prefix = letters.replace(/^[0-9]+/, '').slice(0, 8);
  return prefix || 'TC';
}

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

// ---------------------------------------------------------------------------------------------------------------
// capabilities.yml

const asList = (value: YamlValue | undefined): string[] | undefined =>
  value === undefined
    ? []
    : Array.isArray(value)
      ? value
      : typeof value === 'string'
        ? [value]
        : Object.keys(value).length === 0
          ? []
          : undefined;

/** `capabilities.yml` with what is wrong in it (messages without file name). */
export function parseCapabilities(text: string): { capabilities: Capabilities; errors: string[] } {
  const { data, errors } = parseSimpleYaml(text);
  const result: Capabilities = { capabilities: [] };
  for (const key of Object.keys(data)) {
    if (key !== 'prefix' && key !== 'capabilities') {
      errors.push(`unknown key "${key}" – only prefix and capabilities`);
    }
  }
  if (data.prefix !== undefined) {
    if (typeof data.prefix === 'string' && PREFIX.test(data.prefix)) {
      result.prefix = data.prefix;
    } else {
      errors.push('prefix must be upper-case letters and digits, e.g. SAUCE');
    }
  }
  const map = data.capabilities;
  if (map === undefined || typeof map === 'string' || Array.isArray(map)) {
    errors.push('capabilities: a map of capability name → { title, jira, confluence } is missing');
    return { capabilities: result, errors };
  }
  for (const [name, raw] of Object.entries(map)) {
    if (!KEBAB.test(name)) {
      errors.push(`capability "${name}" must be kebab-case, like the folder src/screenplay/<capability>`);
    }
    const entry: YamlMap = typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
    if (raw !== entry) {
      errors.push(`capability "${name}" must be a map (title, jira, confluence)`);
    }
    for (const key of Object.keys(entry)) {
      if (!['title', 'jira', 'confluence'].includes(key)) {
        errors.push(`capability "${name}": unknown key "${key}" – only title, jira, confluence`);
      }
    }
    const jira: YamlMap =
      entry.jira && typeof entry.jira === 'object' && !Array.isArray(entry.jira) ? entry.jira : {};
    if (entry.jira !== undefined && entry.jira !== jira) {
      errors.push(`capability "${name}": jira must be a map with components and labels`);
    }
    for (const key of Object.keys(jira)) {
      if (!['components', 'labels'].includes(key)) {
        errors.push(`capability "${name}": unknown jira key "${key}" – only components, labels`);
      }
    }
    const components = asList(jira.components);
    const labels = asList(jira.labels);
    const confluence = asList(entry.confluence);
    if (!components || !labels) {
      errors.push(`capability "${name}": jira components and labels must be lists`);
    }
    if (!confluence || confluence.some((id) => !/^\d+$/.test(id))) {
      errors.push(`capability "${name}": confluence must be a list of page ids (digits)`);
    }
    result.capabilities.push({
      name,
      title: typeof entry.title === 'string' ? entry.title : name,
      jira: { components: components ?? [], labels: labels ?? [] },
      confluence: (confluence ?? []).filter((id) => /^\d+$/.test(id)),
    });
  }
  return { capabilities: result, errors };
}

/**
 * The capabilities a Jira ticket touches, through its components and labels (case-insensitive) – the start of a
 * release scope: the library cases of these capabilities are the suggested regression set.
 */
export function capabilitiesForTicket(
  capabilities: Capability[],
  ticket: { components?: string[]; labels?: string[] },
): string[] {
  const lower = (values: string[] | undefined) => new Set((values ?? []).map((value) => value.toLowerCase()));
  const components = lower(ticket.components);
  const labels = lower(ticket.labels);
  return capabilities
    .filter(
      (capability) =>
        capability.jira.components.some((component) => components.has(component.toLowerCase())) ||
        capability.jira.labels.some((label) => labels.has(label.toLowerCase())),
    )
    .map((capability) => capability.name);
}

// ---------------------------------------------------------------------------------------------------------------
// test case files

/** `spec/web/cart.spec.ts#lets a customer …` → file and test title. */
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

const SECTIONS: Record<string, 'preconditions' | 'steps' | 'expectedResults' | 'gherkin'> = {
  preconditions: 'preconditions',
  precondition: 'preconditions',
  steps: 'steps',
  'expected results': 'expectedResults',
  'expected result': 'expectedResults',
  gherkin: 'gherkin',
};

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

/** The sections `## Preconditions`, `## Steps`, `## Expected results` and `## Gherkin` of a case body. */
export function parseTestCaseBody(
  body: string,
): Pick<TestCaseContent, 'preconditions' | 'steps' | 'expectedResults' | 'gherkin'> {
  const result: Pick<TestCaseContent, 'preconditions' | 'steps' | 'expectedResults' | 'gherkin'> = {
    preconditions: [],
    steps: [],
    expectedResults: [],
  };
  const parts = body.split(/^##[ \t]+(.+?)[ \t]*$/m);
  for (let index = 1; index < parts.length; index += 2) {
    const name = SECTIONS[parts[index]!.toLowerCase()];
    const content = parts[index + 1] ?? '';
    if (name === 'gherkin') {
      const fenced = /```[\w-]*\r?\n([\s\S]*?)\r?\n```/.exec(content);
      const gherkin = (fenced ? fenced[1]! : content).trim();
      if (gherkin) {
        result.gherkin = gherkin;
      }
    } else if (name) {
      result[name] = items(content);
    }
  }
  return result;
}

/**
 * Content hash of a case – what is published to Octane: title, priority, preconditions, steps, expected results and
 * Gherkin. Whitespace differences do not count. 16 hex characters.
 */
export function testCaseHash(content: TestCaseContent): string {
  const normal = (value: string) => value.replace(/\s+/g, ' ').trim();
  const canonical = JSON.stringify([
    normal(content.title),
    content.priority,
    content.preconditions.map(normal),
    content.steps.map(normal),
    content.expectedResults.map(normal),
    normal(content.gherkin ?? ''),
  ]);
  return crypto.createHash('sha256').update(canonical).digest('hex').slice(0, 16);
}

const oneOf = <T extends string>(values: readonly T[], value: string | undefined): value is T =>
  value !== undefined && (values as readonly string[]).includes(value);

/**
 * A test case file: its fields and what is wrong with them on their own (messages without file name). Checks that
 * need other files – folder, unique id, capabilities, spec files – are in {@link scanLibrary}.
 */
export function parseTestCase(text: string): {
  testCase?: TestCase;
  problems: Array<Omit<QaProblem, 'file'>>;
} {
  const problems: Array<Omit<QaProblem, 'file'>> = [];
  const error = (message: string) => problems.push({ level: 'error', message });
  const warning = (message: string) => problems.push({ level: 'warning', message });
  const parsed = parseFrontMatter(text);
  if (!parsed) {
    error('has no front matter (--- type: test-case … ---)');
    return { problems };
  }
  const { data, body } = parsed;
  const field = (key: string) => frontMatterText(data, key);
  for (const key of Object.keys(data)) {
    if (!KNOWN_FIELDS.has(key)) {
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
    error('front matter: capability must be kebab-case, as in src/screenplay/<capability>');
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
  const specs = frontMatterList(data, 'specs').map(parseSpecLink);
  for (const spec of specs) {
    if (!/^spec\/.+\.spec\.ts$/.test(spec.file)) {
      error(`front matter: spec ${formatSpecLink(spec)} must be spec/<kind>/<name>.spec.ts[#<test title>]`);
    }
  }
  const sections = parseTestCaseBody(body);
  const content = { title, priority: priority ?? '', ...sections };
  const done = status === 'reviewed' || status === 'published';
  if ((kind === 'automated' || kind === 'both') && done && specs.length === 0) {
    error(`kind ${kind} and status ${status} need the automated test in specs: [spec/…#<test title>]`);
  }
  if ((kind === 'manual' || kind === 'both') && done) {
    if (sections.steps.length === 0) {
      error(`kind ${kind} and status ${status} need ## Steps`);
    }
    if (sections.expectedResults.length === 0) {
      error(`kind ${kind} and status ${status} need ## Expected results`);
    }
  }
  if (kind === 'manual' && specs.length > 0) {
    warning('kind manual but specs are linked – set kind: both or remove the specs');
  }
  if (status === 'published' && !octane) {
    warning('status published but no octane id – publish it to Octane from COVA Studio');
  }
  if (octane && !octaneHash) {
    warning('octane id without octaneHash – publish it again to record the content hash');
  }
  if (octaneHash && problems.every((problem) => problem.level !== 'error')) {
    const hash = testCaseHash(content);
    if (hash !== octaneHash) {
      warning(
        `changed since the last publish to Octane (hash ${hash}, Octane ${octaneHash}) – publish it again`,
      );
    }
  }
  if (problems.some((problem) => problem.level === 'error')) {
    return { problems };
  }
  return {
    testCase: {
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
      tags: frontMatterList(data, 'tags'),
      jira: frontMatterList(data, 'jira'),
      ...sections,
    },
    problems,
  };
}

const yamlValue = (value: string) =>
  /^[\w./@-][\w ./@()'-]*$/.test(value) && !/^(true|false|null|\d+)$/i.test(value) && !value.endsWith(' ')
    ? value
    : value.includes("'")
      ? `"${value}"`
      : `'${value}'`;

/** A test case file from its fields – for "new case" and "publish to Octane" (writes `octane`, `octaneHash`). */
export function renderTestCase(testCase: TestCase): string {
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
    testCase.specs.length === 0 ? 'specs: []' : 'specs:',
    ...testCase.specs.map((spec) => `  - ${yamlValue(formatSpecLink(spec))}`),
    ...(testCase.tags.length > 0 ? [`tags: [${testCase.tags.map(yamlValue).join(', ')}]`] : []),
    ...(testCase.jira.length > 0 ? [`jira: [${testCase.jira.map(yamlValue).join(', ')}]`] : []),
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
  section('Preconditions', testCase.preconditions);
  section('Steps', testCase.steps, true);
  section('Expected results', testCase.expectedResults);
  if (testCase.gherkin) {
    lines.push('## Gherkin', '', '```gherkin', testCase.gherkin, '```', '');
  }
  return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------------------------
// project scan

const slash = (file: string) => file.split(path.sep).join('/');

function specFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) {
    return [];
  }
  return fs
    .readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.spec.ts'))
    .map((entry) => path.join(entry.parentPath, entry.name))
    .sort();
}

/** `testCase('ID')` calls in a spec file. */
export function testCaseIdsInSource(source: string): string[] {
  return [...source.matchAll(/\btestCase\(\s*(['"`])([^'"`]+)\1\s*\)/g)].map((match) => match[2]!);
}

/** A test with this title in a spec source: `it('<title>'` (or `test(`, `it.fixme(` …) with any quote. */
function hasTestTitled(source: string, title: string): boolean {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(?:it|test)(?:\\.\\w+)?\\(\\s*(['"\`])${escaped}\\1`).test(source);
}

/** The test library of a project in `qa/library/`: capabilities, cases and every problem. */
export function scanLibrary(root: string, project: string): LibraryScan {
  const dir = path.join(root, 'qa', LIBRARY_DIR);
  const scan: LibraryScan = {
    exists: fs.existsSync(dir),
    prefix: defaultPrefix(project),
    capabilities: [],
    cases: [],
    problems: [],
  };
  const problems = scan.problems;
  const relative = (file: string) => slash(path.relative(root, file));
  const capabilitiesFile = path.join(dir, CAPABILITIES_FILE);
  let known: Set<string> | undefined;
  if (fs.existsSync(capabilitiesFile)) {
    const { capabilities, errors } = parseCapabilities(fs.readFileSync(capabilitiesFile, 'utf8'));
    scan.prefix = capabilities.prefix ?? scan.prefix;
    scan.capabilities = capabilities.capabilities;
    known = new Set(capabilities.capabilities.map((capability) => capability.name));
    for (const message of errors) {
      problems.push({ level: 'error', file: relative(capabilitiesFile), message });
    }
  } else if (scan.exists) {
    problems.push({
      level: 'error',
      file: relative(capabilitiesFile),
      message: 'is missing – it maps every capability to Jira components/labels and Confluence pages',
    });
  }
  if (!scan.exists) {
    return scan;
  }

  const ids = new Map<string, string>();
  const files = new Set<string>();
  for (const entry of fs
    .readdirSync(dir, { withFileTypes: true })
    .sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) {
      if (entry.name !== CAPABILITIES_FILE) {
        problems.push({
          level: 'error',
          file: relative(path.join(dir, entry.name)),
          message: `does not belong here – qa/library/ holds ${CAPABILITIES_FILE} and one folder per capability`,
        });
      }
      continue;
    }
    const folder = entry.name;
    const folderFile = `qa/${LIBRARY_DIR}/${folder}/`;
    if (known && !known.has(folder)) {
      problems.push({
        level: 'error',
        file: folderFile,
        message: `capability "${folder}" is not in ${CAPABILITIES_FILE}`,
      });
    }
    for (const name of fs.readdirSync(path.join(dir, folder)).sort()) {
      const file = `${folderFile}${name}`;
      const base = name.replace(/\.md$/, '');
      if (!name.endsWith('.md') || !TEST_CASE_ID.test(base)) {
        problems.push({
          level: 'error',
          file,
          message: 'must be <PREFIX>-TC-<nnnn>.md, one test case per file',
        });
        continue;
      }
      files.add(base);
      const text = fs.readFileSync(path.join(root, file), 'utf8');
      const { testCase, problems: own } = parseTestCase(text);
      problems.push(...own.map((problem) => ({ ...problem, file })));
      if (!testCase) {
        continue;
      }
      if (testCase.id !== base) {
        problems.push({
          level: 'error',
          file,
          message: `front matter: id must be ${base}, as in the file name`,
        });
      }
      if (!testCase.id.startsWith(`${scan.prefix}-TC-`)) {
        problems.push({
          level: 'error',
          file,
          message: `id must start with ${scan.prefix}-TC- (prefix of this project, ${CAPABILITIES_FILE})`,
        });
      }
      const other = ids.get(testCase.id);
      if (other) {
        problems.push({ level: 'error', file, message: `id ${testCase.id} is used by ${other} too` });
      }
      ids.set(testCase.id, file);
      if (testCase.capability !== folder) {
        problems.push({
          level: 'error',
          file,
          message: `front matter: capability must be "${folder}", the folder of the file`,
        });
      }
      for (const spec of testCase.specs) {
        const specPath = path.join(root, spec.file);
        if (!fs.existsSync(specPath)) {
          problems.push({ level: 'error', file, message: `front matter: spec ${spec.file} does not exist` });
          continue;
        }
        const source = fs.readFileSync(specPath, 'utf8');
        if (spec.test && !hasTestTitled(source, spec.test)) {
          problems.push({
            level: 'error',
            file,
            message: `front matter: ${spec.file} has no test titled "${spec.test}"`,
          });
        } else if (testCase.status !== 'obsolete' && !testCaseIdsInSource(source).includes(testCase.id)) {
          problems.push({
            level: 'warning',
            file,
            message: `${spec.file} does not name this case – add annotation: [testCase('${testCase.id}')] to the test`,
          });
        }
      }
      const content = { title: testCase.title, priority: testCase.priority, ...parseTestCaseBody(text) };
      scan.cases.push({ ...testCase, file, hash: testCaseHash(content) });
    }
  }

  // the other direction: every testCase('…') in a spec names a case of the library
  // with a duplicate id, the first file counts
  const byId = new Map([...scan.cases].reverse().map((testCase) => [testCase.id, testCase]));
  for (const specPath of specFiles(path.join(root, 'spec'))) {
    const spec = relative(specPath);
    for (const id of new Set(testCaseIdsInSource(fs.readFileSync(specPath, 'utf8')))) {
      const testCase = byId.get(id);
      if (!testCase) {
        if (!files.has(id)) {
          problems.push({
            level: 'error',
            file: spec,
            message: `testCase('${id}') is not in qa/${LIBRARY_DIR}/`,
          });
        }
      } else if (testCase.status === 'obsolete') {
        problems.push({ level: 'warning', file: spec, message: `testCase('${id}') is obsolete` });
      } else if (!testCase.specs.some((link) => link.file === spec)) {
        problems.push({
          level: 'warning',
          file: testCase.file,
          message: `${spec} names this case – add it to specs: [${spec}#<test title>]`,
        });
      }
    }
  }
  return scan;
}

const cell = (value: string) => value.replace(/\|/g, '\\|').replace(/\s+/g, ' ').trim();

/** The "Test library" section of `qa/README.md` (lines, links relative to `qa/`). */
export function renderLibrarySection(library: Pick<LibraryScan, 'cases'> | undefined): string[] {
  const lines = ['## Test library', ''];
  const cases = [...(library?.cases ?? [])].sort(
    (a, b) => a.capability.localeCompare(b.capability) || a.id.localeCompare(b.id),
  );
  if (cases.length === 0) {
    lines.push(
      'None yet – one file per case in `qa/library/<capability>/<ID>.md`, see docs/guide/test-library.md.',
    );
    return lines;
  }
  lines.push(
    '| Capability | Id | Title | Kind | Priority | Regression | Status | Octane |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const testCase of cases) {
    const link = testCase.file.replace(/^qa\//, '');
    lines.push(
      `| ${testCase.capability} | [${testCase.id}](${link}) | ${cell(testCase.title)} | ${testCase.kind} | ` +
        `${testCase.priority} | ${testCase.regression ? 'yes' : 'no'} | ${testCase.status} | ${testCase.octane ?? '–'} |`,
    );
  }
  return lines;
}
