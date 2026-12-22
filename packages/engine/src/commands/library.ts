import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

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

import { loadRules } from '../rules.js';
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
 * cases by domain and business capability, manual and automated, reviewed in Git and published to Octane
 * (docs/decisions/0009-domains.md).
 *
 * ```text
 * requirements/domains.yml                            shared catalog: domain → capabilities, Jira, Confluence
 * qa/library/capabilities.yml                         id prefix, and the catalog or the project's own domains
 * qa/library/<domain>/<capability>/<PREFIX>-TC-<n>.md one test case
 * ```
 *
 * The string functions (`parse…`, `validate…`, `render…`, `nextTestCaseId`, `testCaseHash`) are pure and shared by
 * `cova qa check / index` and the COVA Studio server; `scanLibrary` reads the files of one project.
 */

export const LIBRARY_DIR = 'library';
export const CAPABILITIES_FILE = 'capabilities.yml';
export const TEST_CASE_TYPE = 'test-case';
export const TEST_CASE_STATUSES = CASE_STATUSES;
export const TEST_CASE_KINDS = CASE_KINDS;
export const TEST_CASE_PRIORITIES = CASE_PRIORITIES;
/** The same form as `testCase()` of `@comdirect-qa/cova-core` accepts. */
export const TEST_CASE_ID = /^([A-Z][A-Z0-9]*)-TC-(\d{4,})$/;
const PREFIX = /^[A-Z][A-Z0-9]*$/;
const KEBAB = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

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

/** A business domain, e.g. `banking`: the first folder below `spec/<kind>/`, `src/screenplay/` and `qa/library/`. */
export interface Domain {
  name: string;
  title: string;
}

/** One capability (use case) of a domain. Its name is unique across all domains. */
export interface Capability {
  name: string;
  domain: string;
  title: string;
  /** What belongs to it, in a few words. */
  scope?: string;
  jira: { components: string[]; labels: string[] };
  /** Confluence page ids of the business requirements. */
  confluence: string[];
}

/** Domains and their capabilities, in the order of the file. */
export interface DomainCatalog {
  domains: Domain[];
  capabilities: Capability[];
}

/** The content of a project's `capabilities.yml`. */
export interface Capabilities extends DomainCatalog {
  /** Prefix of the case ids, e.g. `SAUCE` for `SAUCE-TC-0001`. */
  prefix?: string;
  /** Shared catalog the domains come from, relative to the repository. */
  catalog?: string;
  /** Names of the catalog's capabilities the project has; without it all of them. */
  selection?: string[];
}

/** A test case file of a project, read by {@link scanLibrary}. */
export interface LibraryCase extends TestCase {
  /** The domain of its capability. */
  domain: string;
  /** Relative to the project, forward slashes. */
  file: string;
  /** Content hash of the file now – differs from `octaneHash` when the case changed since its last publish. */
  hash: string;
}

/** Whether a published case was automated (or no longer is) since then, so its test in Octane is of the wrong kind. */
const kindChanged = (testCase: Pick<TestCase, 'octane' | 'octaneKind' | 'kind'>): boolean =>
  Boolean(testCase.octane && testCase.octaneKind && testCase.octaneKind !== octaneKindOf(testCase));

/** Whether a published case changed since its last publish to Octane. */
export const changedSincePublish = (
  testCase: Pick<LibraryCase, 'octane' | 'octaneHash' | 'octaneKind' | 'kind' | 'hash'>,
): boolean =>
  Boolean(testCase.octane && testCase.octaneHash && testCase.octaneHash !== testCase.hash) ||
  kindChanged(testCase);

export interface LibraryScan {
  /** Whether `qa/library/` exists. */
  exists: boolean;
  prefix: string;
  domains: Domain[];
  capabilities: Capability[];
  cases: LibraryCase[];
  /** What a test case of the project looks like. */
  definition: TestCaseDefinition;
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

const asMap = (value: YamlValue | undefined): YamlMap | undefined =>
  value !== undefined && typeof value !== 'string' && !Array.isArray(value) ? value : undefined;

/** One entry below `capabilities:` of a domain; what is wrong goes to `errors`. */
function parseCapability(name: string, domain: string, raw: YamlValue, errors: string[]): Capability {
  if (!KEBAB.test(name)) {
    errors.push(
      `capability "${name}" must be kebab-case, like the folder src/screenplay/${domain}/<capability>`,
    );
  }
  const entry = asMap(raw) ?? {};
  if (raw !== entry) {
    errors.push(`capability "${name}" must be a map (title, scope, jira, confluence)`);
  }
  for (const key of Object.keys(entry)) {
    if (!['title', 'scope', 'jira', 'confluence'].includes(key)) {
      errors.push(`capability "${name}": unknown key "${key}" – only title, scope, jira, confluence`);
    }
  }
  const jira = asMap(entry.jira) ?? {};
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
  return {
    name,
    domain,
    title: typeof entry.title === 'string' ? entry.title : name,
    ...(typeof entry.scope === 'string' ? { scope: entry.scope } : {}),
    jira: { components: components ?? [], labels: labels ?? [] },
    confluence: (confluence ?? []).filter((id) => /^\d+$/.test(id)),
  };
}

/** The map below `domains:`, of a project's `capabilities.yml` or of a shared catalog. */
function parseDomains(value: YamlValue | undefined, errors: string[]): DomainCatalog {
  const result: DomainCatalog = { domains: [], capabilities: [] };
  const map = asMap(value);
  if (!map) {
    errors.push('domains: a map of domain name → { title, capabilities } is missing');
    return result;
  }
  const domainOf = new Map<string, string>();
  for (const [name, raw] of Object.entries(map)) {
    if (!KEBAB.test(name)) {
      errors.push(`domain "${name}" must be kebab-case, like the folder spec/<kind>/<domain>`);
    }
    const entry = asMap(raw) ?? {};
    for (const key of Object.keys(entry)) {
      if (!['title', 'capabilities'].includes(key)) {
        errors.push(`domain "${name}": unknown key "${key}" – only title, capabilities`);
      }
    }
    const capabilities = asMap(entry.capabilities);
    if (!capabilities) {
      errors.push(`domain "${name}": capabilities, a map of capability name → { title, … }, is missing`);
    }
    result.domains.push({ name, title: typeof entry.title === 'string' ? entry.title : name });
    for (const [capability, content] of Object.entries(capabilities ?? {})) {
      const other = domainOf.get(capability);
      if (other) {
        errors.push(
          `capability "${capability}" is in the domains ${other} and ${name} – a name is used once`,
        );
        continue;
      }
      domainOf.set(capability, name);
      result.capabilities.push(parseCapability(capability, name, content, errors));
    }
  }
  return result;
}

/** A shared catalog (`requirements/domains.yml`) with what is wrong in it (messages without file name). */
export function parseCatalog(text: string): { catalog: DomainCatalog; errors: string[] } {
  const { data, errors } = parseSimpleYaml(text);
  for (const key of Object.keys(data)) {
    if (key !== 'domains') {
      errors.push(`unknown key "${key}" – only domains`);
    }
  }
  return { catalog: parseDomains(data.domains, errors), errors };
}

/**
 * `capabilities.yml` with what is wrong in it (messages without file name). With `catalog`, the domains come from
 * that file and `capabilities` lists the ones the project has; otherwise the project defines its own `domains`.
 */
export function parseCapabilities(text: string): { capabilities: Capabilities; errors: string[] } {
  const { data, errors } = parseSimpleYaml(text);
  const result: Capabilities = { domains: [], capabilities: [] };
  for (const key of Object.keys(data)) {
    if (!['prefix', 'catalog', 'capabilities', 'domains'].includes(key)) {
      errors.push(`unknown key "${key}" – only prefix, catalog, capabilities and domains`);
    }
  }
  if (data.prefix !== undefined) {
    if (typeof data.prefix === 'string' && PREFIX.test(data.prefix)) {
      result.prefix = data.prefix;
    } else {
      errors.push('prefix must be upper-case letters and digits, e.g. SAUCE');
    }
  }
  if (data.catalog === undefined) {
    if (data.capabilities !== undefined) {
      errors.push('capabilities belong below a domain (domains: <domain>: capabilities:), or need a catalog');
    }
    Object.assign(result, parseDomains(data.domains, errors));
    return { capabilities: result, errors };
  }
  if (typeof data.catalog !== 'string') {
    errors.push('catalog must be a file of the repository, e.g. requirements/domains.yml');
    return { capabilities: result, errors };
  }
  result.catalog = data.catalog;
  if (data.domains !== undefined) {
    errors.push('domains come from the catalog – remove them here or remove "catalog"');
  }
  if (data.capabilities !== undefined) {
    if (Array.isArray(data.capabilities)) {
      result.selection = data.capabilities;
    } else {
      errors.push('capabilities must be a list of names of the catalog (without it: all of them)');
    }
  }
  return { capabilities: result, errors };
}

/** A file of the repository, seen from a project: next to the project or in a folder above it. */
function findAbove(root: string, file: string): string | undefined {
  for (let dir = path.resolve(root); ; dir = path.dirname(dir)) {
    const candidate = path.join(dir, file);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    if (dir === path.dirname(dir)) {
      return undefined;
    }
  }
}

/** The domains and capabilities a project has: its own, or its selection of the shared catalog. */
function resolveCatalog(
  root: string,
  { catalog, selection, domains, capabilities }: Capabilities,
): DomainCatalog & { errors: string[] } {
  if (!catalog) {
    return { domains, capabilities, errors: [] };
  }
  const file = findAbove(root, catalog);
  if (!file) {
    return { domains: [], capabilities: [], errors: [`catalog ${catalog} does not exist`] };
  }
  const shared = parseCatalog(fs.readFileSync(file, 'utf8'));
  const errors = shared.errors.map((message) => `${catalog}: ${message}`);
  if (!selection) {
    return { ...shared.catalog, errors };
  }
  const names = new Set(shared.catalog.capabilities.map((capability) => capability.name));
  for (const name of selection.filter((name) => !names.has(name))) {
    errors.push(`capability "${name}" is not in ${catalog}`);
  }
  const chosen = shared.catalog.capabilities.filter((capability) => selection.includes(capability.name));
  return {
    domains: shared.catalog.domains.filter((domain) => chosen.some((entry) => entry.domain === domain.name)),
    capabilities: chosen,
    errors,
  };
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
export function hasTestTitled(source: string, title: string): boolean {
  const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b(?:it|test)(?:\\.\\w+)?\\(\\s*(['"\`])${escaped}\\1`).test(source);
}

/** The folders `<domain>/<capability>` of a library; every other file is reported as stray. */
function capabilityFolders(
  dir: string,
  stray: (file: string) => void,
): Array<{ domain: string; folder: string }> {
  const entries = (folder: string) =>
    fs.readdirSync(folder, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const folders: Array<{ domain: string; folder: string }> = [];
  for (const domain of entries(dir)) {
    if (!domain.isDirectory()) {
      if (domain.name !== CAPABILITIES_FILE) {
        stray(path.join(dir, domain.name));
      }
      continue;
    }
    for (const folder of entries(path.join(dir, domain.name))) {
      if (folder.isDirectory()) {
        folders.push({ domain: domain.name, folder: folder.name });
      } else {
        stray(path.join(dir, domain.name, folder.name));
      }
    }
  }
  return folders;
}

/** Why `<domain>/<capability>` is not a folder of the project's domains; without capability only the domain counts. */
function folderProblem(
  domainOf: Map<string, string>,
  domain: string,
  capability: string | undefined,
): string | undefined {
  if (![...domainOf.values()].includes(domain)) {
    return `domain "${domain}" is not in ${CAPABILITIES_FILE} or its catalog`;
  }
  if (capability === undefined || domainOf.get(capability) === domain) {
    return undefined;
  }
  const other = domainOf.get(capability);
  return other
    ? `capability "${capability}" belongs to the domain ${other}`
    : `capability "${capability}" is not in ${CAPABILITIES_FILE} or its catalog`;
}

/** The test library of a project in `qa/library/`: capabilities, cases and every problem. */
export function scanLibrary(root: string, project: string): LibraryScan {
  const dir = path.join(root, 'qa', LIBRARY_DIR);
  const rules = loadRules(root);
  const scan: LibraryScan = {
    exists: fs.existsSync(dir),
    prefix: defaultPrefix(project),
    domains: [],
    capabilities: [],
    cases: [],
    definition: rules.testCase,
    problems: [],
  };
  const problems = scan.problems;
  const report = (rule: StandardRuleId, file: string, message: string) =>
    problems.push(...ruled(rules, rule, message).map((problem) => ({ ...problem, file })));
  const relative = (file: string) => slash(path.relative(root, file));
  const capabilitiesFile = path.join(dir, CAPABILITIES_FILE);
  let domainOf: Map<string, string> | undefined;
  if (fs.existsSync(capabilitiesFile)) {
    const { capabilities, errors } = parseCapabilities(fs.readFileSync(capabilitiesFile, 'utf8'));
    scan.prefix = capabilities.prefix ?? scan.prefix;
    const resolved = resolveCatalog(root, capabilities);
    scan.domains = resolved.domains;
    scan.capabilities = resolved.capabilities;
    domainOf = new Map(scan.capabilities.map((capability) => [capability.name, capability.domain]));
    for (const message of [...errors, ...resolved.errors]) {
      problems.push({ level: 'error', file: relative(capabilitiesFile), message });
    }
  } else if (scan.exists) {
    problems.push({
      level: 'error',
      file: relative(capabilitiesFile),
      message: 'is missing – it holds the id prefix and the domains of the project',
    });
  }
  if (!scan.exists) {
    return scan;
  }

  const ids = new Map<string, string>();
  const files = new Set<string>();
  for (const { domain, folder } of capabilityFolders(dir, (file) => {
    problems.push({
      level: 'error',
      file: relative(file),
      message: `does not belong here – qa/library/ holds ${CAPABILITIES_FILE} and the folders <domain>/<capability>/`,
    });
  })) {
    const folderFile = `qa/${LIBRARY_DIR}/${domain}/${folder}/`;
    const problem = domainOf && folderProblem(domainOf, domain, folder);
    if (problem) {
      problems.push({ level: 'error', file: folderFile, message: problem });
    }
    for (const name of fs.readdirSync(path.join(dir, domain, folder)).sort()) {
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
      const { testCase, problems: own } = parseTestCase(text, rules);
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
          report(
            'library/spec-names-case',
            file,
            `${spec.file} does not name this case – add annotation: [testCase('${testCase.id}')] to the test`,
          );
        }
      }
      scan.cases.push({ ...testCase, domain, file, hash: testCaseHash(testCase) });
    }
  }

  // the other direction: every testCase('…') in a spec names a case of the library
  // with a duplicate id, the first file counts
  const byId = new Map([...scan.cases].reverse().map((testCase) => [testCase.id, testCase]));
  for (const specPath of specFiles(path.join(root, 'spec'))) {
    const spec = relative(specPath);
    // spec/<kind>/<domain>/<capability>/…; a spec directly in spec/<kind>/ belongs to no domain
    const [domain, capability] = spec.split('/').slice(2, -1);
    const problem = domainOf && domain !== undefined && folderProblem(domainOf, domain, capability);
    if (problem) {
      problems.push({ level: 'error', file: spec, message: problem });
    }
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
        report('library/no-obsolete-case', spec, `testCase('${id}') is obsolete`);
      } else if (!testCase.specs.some((link) => link.file === spec)) {
        report(
          'library/case-lists-spec',
          testCase.file,
          `${spec} names this case – add it to specs: [${spec}#<test title>]`,
        );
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
    (a, b) =>
      a.domain.localeCompare(b.domain) ||
      a.capability.localeCompare(b.capability) ||
      a.id.localeCompare(b.id),
  );
  if (cases.length === 0) {
    lines.push(
      'None yet – one file per case in `qa/library/<domain>/<capability>/<ID>.md`, see docs/guide/test-library.md.',
    );
    return lines;
  }
  lines.push(
    '| Domain | Capability | Id | Title | Kind | Priority | Regression | Status | Octane |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  );
  for (const testCase of cases) {
    const link = testCase.file.replace(/^qa\//, '');
    lines.push(
      `| ${testCase.domain} | ${testCase.capability} | [${testCase.id}](${link}) | ${cell(testCase.title)} | ${testCase.kind} | ` +
        `${testCase.priority} | ${testCase.regression ? 'yes' : 'no'} | ${testCase.status} | ${testCase.octane ?? '–'} |`,
    );
  }
  return lines;
}
