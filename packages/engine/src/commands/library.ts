import fs from 'node:fs';
import path from 'node:path';

import type { StandardRuleId, TestCaseDefinition } from '@comdirect-qa/cova-core/rules';

import { loadRules } from '../rules.js';
import type { QaProblem } from './frontMatter.js';
import { type Capability, type Domain, parseCapabilities, resolveCatalog } from '../library/domains.js';
import {
  kindChanged,
  parseTestCase,
  ruled,
  TEST_CASE_ID,
  type TestCase,
  testCaseHash,
} from '../library/testCase.js';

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

export * from '../library/domains.js';
export * from '../library/testCase.js';

/** A test case file of a project, read by {@link scanLibrary}. */
export interface LibraryCase extends TestCase {
  /** The domain of its capability. */
  domain: string;
  /** Relative to the project, forward slashes. */
  file: string;
  /** Content hash of the file now – differs from `octaneHash` when the case changed since its last publish. */
  hash: string;
}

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

/** Default id prefix of a project without `prefix:` in `capabilities.yml`: its name, upper case, at most 8 letters. */
export function defaultPrefix(project: string): string {
  const letters = project.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const prefix = letters.replace(/^[0-9]+/, '').slice(0, 8);
  return prefix || 'TC';
}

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
