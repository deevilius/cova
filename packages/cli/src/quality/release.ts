import fs from 'node:fs';
import path from 'node:path';

import type { Build, JiraIssue, OctaneDefect, OctaneRun, TestSummary } from '@comdirect-qa/cova-integrations';

import { parseSimpleYaml, type QaProblem } from '../commands/frontMatter.js';
import { capabilitiesForTicket, type LibraryCase, type LibraryScan } from '../commands/library.js';
import type { CaseResult } from './results.js';

/**
 * A release of the bank is a Jira fix version (plan phase 3). Its scope – the tickets and the library cases that
 * are tested for its acceptance – is a file in the repository, reviewed like code:
 *
 * ```yaml
 * type: release
 * version: '2026.12'
 * jira: SHOP                  # Jira project of the fix version
 * stage: abn                  # stage the acceptance runs on
 * tickets: [SHOP-101, SHOP-102]
 * cases: [SAUCE-TC-0003, SAUCE-TC-0005]
 * ```
 *
 * The go/no-go is evaluated live from the library, Octane, Jenkins and Jira (`evaluateGate`), never stored as
 * truth: the file says what is in scope, the tools say whether it is done.
 */

export const RELEASES_DIR = path.join('qa', 'releases');
const VERSION = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/;
const TICKET = /^[A-Z][A-Z0-9_]*-\d+$/;
const CASE = /^[A-Z][A-Z0-9]*-TC-\d{4,}$/;
const KNOWN = new Set(['type', 'version', 'jira', 'stage', 'tickets', 'cases', 'created', 'notes']);

export interface Release {
  version: string;
  jira?: string;
  stage?: string;
  created?: string;
  notes?: string;
  tickets: string[];
  cases: string[];
}

export interface ReleaseFile extends Release {
  /** Relative to the repository root, forward slashes. */
  file: string;
}

/** `qa/releases/2026.12.yml` – the version with everything but letters, digits, dot and dash as `-`. */
export function releaseFileName(version: string): string {
  return `${version.trim().replace(/[^A-Za-z0-9.-]+/g, '-')}.yml`;
}

/** Checks a release (also one that comes from the browser); messages without file name. */
export function validateRelease(release: Release): string[] {
  const errors: string[] = [];
  if (!VERSION.test(release.version)) {
    errors.push('version: the Jira fix version, e.g. 2026.12 (letters, digits, . _ - and spaces)');
  }
  if (release.jira !== undefined && !/^[A-Z][A-Z0-9_]*$/.test(release.jira)) {
    errors.push('jira: a Jira project key, e.g. SHOP');
  }
  if (release.stage !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(release.stage)) {
    errors.push('stage: the name of a stage, e.g. abn');
  }
  const bad = (values: string[], pattern: RegExp) => values.filter((value) => !pattern.test(value));
  if (bad(release.tickets, TICKET).length) {
    errors.push(`tickets: not Jira keys: ${bad(release.tickets, TICKET).join(', ')}`);
  }
  if (bad(release.cases, CASE).length) {
    errors.push(`cases: not test case ids: ${bad(release.cases, CASE).join(', ')}`);
  }
  if (new Set(release.cases).size !== release.cases.length) {
    errors.push('cases: an id is listed twice');
  }
  return errors;
}

/** A release file with what is wrong in it. */
export function parseRelease(text: string): { release: Release; errors: string[] } {
  const { data, errors } = parseSimpleYaml(text);
  const text_ = (key: string) => (typeof data[key] === 'string' ? (data[key] as string) : undefined);
  const list = (key: string) => {
    const value = data[key];
    if (value === undefined) {
      return [];
    }
    if (!Array.isArray(value)) {
      errors.push(`${key} must be a list`);
      return [];
    }
    return value;
  };
  for (const key of Object.keys(data)) {
    if (!KNOWN.has(key)) {
      errors.push(`unknown key "${key}"`);
    }
  }
  if (data.type !== 'release') {
    errors.push('type: release is missing');
  }
  const release: Release = {
    version: text_('version') ?? '',
    ...(text_('jira') ? { jira: text_('jira') } : {}),
    ...(text_('stage') ? { stage: text_('stage') } : {}),
    ...(text_('created') ? { created: text_('created') } : {}),
    ...(text_('notes') ? { notes: text_('notes') } : {}),
    tickets: list('tickets'),
    cases: list('cases'),
  };
  return { release, errors: [...errors, ...validateRelease(release)] };
}

const quote = (value: string) => `'${value.replace(/'/g, "''")}'`;
const inline = (values: string[]) => `[${values.join(', ')}]`;

export function renderRelease(release: Release): string {
  return [
    '# Scope of a release (Jira fix version) – COVA Studio, docs/guide/releases.md',
    'type: release',
    `version: ${quote(release.version)}`,
    ...(release.jira ? [`jira: ${release.jira}`] : []),
    ...(release.stage ? [`stage: ${release.stage}`] : []),
    ...(release.created ? [`created: ${quote(release.created)}`] : []),
    ...(release.notes ? [`notes: ${quote(release.notes.replace(/\s+/g, ' '))}`] : []),
    `tickets: ${inline(release.tickets)}`,
    `cases: ${inline(release.cases)}`,
    '',
  ].join('\n');
}

/** The release files of a repository, newest version name first, with their problems. */
export function scanReleases(root: string): { releases: ReleaseFile[]; problems: QaProblem[] } {
  const dir = path.join(root, RELEASES_DIR);
  const releases: ReleaseFile[] = [];
  const problems: QaProblem[] = [];
  let names: string[];
  try {
    names = fs.readdirSync(dir).filter((name) => name.endsWith('.yml'));
  } catch {
    return { releases, problems };
  }
  for (const name of names) {
    const file = `qa/releases/${name}`;
    const { release, errors } = parseRelease(fs.readFileSync(path.join(dir, name), 'utf8'));
    errors.forEach((message) => problems.push({ file, level: 'error', message }));
    if (release.version && releaseFileName(release.version) !== name) {
      problems.push({
        file,
        level: 'error',
        message: `file name must be ${releaseFileName(release.version)}`,
      });
    }
    releases.push({ ...release, file });
  }
  releases.sort((a, b) => b.version.localeCompare(a.version, undefined, { numeric: true }));
  return { releases, problems };
}

/** Writes a release file; returns its path relative to the repository. */
export function writeRelease(root: string, release: Release): string {
  const errors = validateRelease(release);
  if (errors.length) {
    throw new Error(errors.join('; '));
  }
  const file = path.join(root, RELEASES_DIR, releaseFileName(release.version));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, renderRelease(release));
  return path.relative(root, file).split(path.sep).join('/');
}

// ---------------------------------------------------------------------------------------------------------------
// scope suggestion

/** The library of one project. */
export interface ProjectLibrary {
  project: string;
  library: LibraryScan;
}

export interface ScopeTicket {
  key: string;
  summary: string;
  status: string;
  done: boolean;
  components: string[];
  labels: string[];
  url: string;
  /** `<project>/<capability>` */
  capabilities: string[];
}

export interface ScopeCapability {
  project: string;
  capability: string;
  title: string;
  tickets: string[];
  cases: string[];
  confluence: string[];
}

export interface ScopeSuggestion {
  tickets: ScopeTicket[];
  capabilities: ScopeCapability[];
  /** Regression cases of the touched capabilities and cases born from the tickets – not obsolete ones. */
  suggested: string[];
  /** Tickets that touch no capability: add a component or label, or the cases by hand. */
  unmapped: string[];
}

export function ticketOf(issue: JiraIssue, capabilities: string[]): ScopeTicket {
  return {
    key: issue.key,
    summary: issue.summary,
    status: issue.status,
    done: issue.statusCategory === 'done',
    components: issue.components,
    labels: issue.labels,
    url: issue.url,
    capabilities,
  };
}

/** From the tickets of a fix version to the capabilities they touch and the library cases to test. */
export function suggestScope(issues: JiraIssue[], libraries: ProjectLibrary[]): ScopeSuggestion {
  const capabilities = new Map<string, ScopeCapability>();
  const suggested = new Set<string>();
  const tickets = issues.map((issue) => {
    const touched: string[] = [];
    for (const { project, library } of libraries) {
      for (const name of capabilitiesForTicket(library.capabilities, issue)) {
        const key = `${project}/${name}`;
        touched.push(key);
        const capability = library.capabilities.find((candidate) => candidate.name === name)!;
        const entry = capabilities.get(key) ?? {
          project,
          capability: name,
          title: capability.title,
          tickets: [],
          cases: library.cases
            .filter((testCase) => testCase.capability === name && testCase.status !== 'obsolete')
            .map((testCase) => testCase.id),
          confluence: capability.confluence,
        };
        entry.tickets.push(issue.key);
        capabilities.set(key, entry);
        library.cases
          .filter(
            (testCase) =>
              testCase.capability === name && testCase.regression && testCase.status !== 'obsolete',
          )
          .forEach((testCase) => suggested.add(testCase.id));
      }
      library.cases
        .filter((testCase) => testCase.jira.includes(issue.key) && testCase.status !== 'obsolete')
        .forEach((testCase) => suggested.add(testCase.id));
    }
    return ticketOf(issue, touched);
  });
  return {
    tickets,
    capabilities: [...capabilities.values()],
    suggested: [...suggested].sort(),
    unmapped: tickets.filter((ticket) => ticket.capabilities.length === 0).map((ticket) => ticket.key),
  };
}

// ---------------------------------------------------------------------------------------------------------------
// gate

export type GateStatus = 'pass' | 'warn' | 'fail' | 'skip';

export interface GateCheck {
  id: string;
  title: string;
  status: GateStatus;
  detail: string;
  /** What does not pass, e.g. case ids or defect names. */
  items: string[];
}

export interface TraceRow {
  id: string;
  project: string;
  title: string;
  capability: string;
  kind: string;
  priority: string;
  status: string;
  octane?: string;
  drift: boolean;
  specs: string[];
  tickets: string[];
  requirements: string[];
  local?: CaseResult;
  octaneRun?: { status: string; started?: string; environment: string[] };
  defects: Array<OctaneDefect & { blocking: boolean }>;
}

export interface GateInput {
  release: Release;
  /** The cases of the scope that are in a library, with their project. */
  cases: Array<LibraryCase & { project: string }>;
  /** The capabilities of each project (for Confluence pages and coverage). */
  libraries: ProjectLibrary[];
  /** Local results by case id. */
  local: Map<string, CaseResult>;
  /** Jira tickets of the scope; undefined when Jira is not configured. */
  tickets?: JiraIssue[];
  /** Octane, by Octane test id; undefined when Octane is not configured. */
  octane?: { runs: Map<string, OctaneRun | undefined>; defects: Map<string, OctaneDefect[]>; error?: string };
  /** The last finished build of the regression job; undefined when Jenkins is not configured. */
  jenkins?: { job: string; build?: Build; summary?: TestSummary; error?: string };
  /** Base address of Confluence pages, for the requirement links. */
  confluenceUrl?: string;
}

export interface GateResult {
  verdict: 'go' | 'no-go' | 'incomplete';
  checks: GateCheck[];
  rows: TraceRow[];
  tickets: ScopeTicket[];
}

const CLOSED = /^(closed|rejected|duplicate|resolved|done|cancel+ed)$/i;
const BLOCKING = /^(critical|urgent|very high|high|blocker|1|2)/i;

export function isOpenDefect(defect: OctaneDefect): boolean {
  return !CLOSED.test(defect.phase.trim());
}

export function isBlockingDefect(defect: OctaneDefect): boolean {
  return isOpenDefect(defect) && BLOCKING.test((defect.severity ?? '').trim());
}

const passed = (status: string) => /^passed$/i.test(status.trim());

function check(
  id: string,
  title: string,
  failing: string[],
  ok: string,
  bad: (n: number) => string,
  level: GateStatus = 'fail',
): GateCheck {
  return failing.length
    ? { id, title, status: level, detail: bad(failing.length), items: failing }
    : { id, title, status: 'pass', detail: ok, items: [] };
}

const skipped = (id: string, title: string, detail: string): GateCheck => ({
  id,
  title,
  status: 'skip',
  detail,
  items: [],
});

/**
 * The go/no-go of a release: every check passes (`go`), one fails (`no-go`), or none fails but some could not be
 * checked because a tool is not configured or did not answer (`incomplete`).
 */
export function evaluateGate(input: GateInput): GateResult {
  const { release } = input;
  const capabilitiesOf = new Map(
    input.libraries.map(({ project, library }) => [project, library.capabilities]),
  );
  const tickets = (input.tickets ?? []).map((issue) =>
    ticketOf(
      issue,
      input.libraries.flatMap(({ project, library }) =>
        capabilitiesForTicket(library.capabilities, issue).map((name) => `${project}/${name}`),
      ),
    ),
  );
  const rows: TraceRow[] = input.cases.map((testCase) => {
    const capability = capabilitiesOf
      .get(testCase.project)
      ?.find((entry) => entry.name === testCase.capability);
    const key = `${testCase.project}/${testCase.capability}`;
    const run = testCase.octane ? input.octane?.runs.get(testCase.octane) : undefined;
    return {
      id: testCase.id,
      project: testCase.project,
      title: testCase.title,
      capability: testCase.capability,
      kind: testCase.kind,
      priority: testCase.priority,
      status: testCase.status,
      ...(testCase.octane ? { octane: testCase.octane } : {}),
      drift: Boolean(testCase.octane && testCase.octaneHash && testCase.octaneHash !== testCase.hash),
      specs: testCase.specs.map((spec) => (spec.test ? `${spec.file}#${spec.test}` : spec.file)),
      tickets: [
        ...new Set([
          ...tickets.filter((ticket) => ticket.capabilities.includes(key)).map((ticket) => ticket.key),
          ...testCase.jira.filter((jira) => release.tickets.includes(jira)),
        ]),
      ],
      requirements: (capability?.confluence ?? []).map((id) =>
        input.confluenceUrl
          ? `${input.confluenceUrl.replace(/\/+$/, '')}/pages/viewpage.action?pageId=${id}`
          : id,
      ),
      ...(input.local.get(testCase.id) ? { local: input.local.get(testCase.id) } : {}),
      ...(run
        ? {
            octaneRun: {
              status: run.status,
              environment: run.environment,
              ...(run.started ? { started: run.started } : {}),
            },
          }
        : {}),
      defects: (testCase.octane ? (input.octane?.defects.get(testCase.octane) ?? []) : [])
        .filter(isOpenDefect)
        .map((defect) => ({ ...defect, blocking: isBlockingDefect(defect) })),
    };
  });
  const known = new Set(input.cases.map((testCase) => testCase.id));
  const checks: GateCheck[] = [];

  checks.push(
    release.cases.length === 0
      ? { id: 'scope', title: 'Scope', status: 'fail', detail: 'no test case in scope', items: [] }
      : check(
          'scope',
          'Scope',
          release.cases.filter((id) => !known.has(id)),
          `${release.cases.length} test cases, all in the library`,
          (n) => `${n} case(s) of the scope are not in the library`,
        ),
  );
  checks.push(
    check(
      'reviewed',
      'Reviewed',
      rows
        .filter((row) => row.status === 'draft' || row.status === 'obsolete')
        .map((row) => `${row.id} (${row.status})`),
      'no draft or obsolete case',
      (n) => `${n} case(s) are draft or obsolete`,
    ),
  );
  checks.push(
    check(
      'octane-record',
      'In Octane',
      rows.filter((row) => !row.octane).map((row) => row.id),
      'every case is published to Octane – the official record',
      (n) => `${n} case(s) are not in Octane: publish them from the test library`,
    ),
  );
  checks.push(
    check(
      'drift',
      'Octane up to date',
      rows.filter((row) => row.drift).map((row) => row.id),
      'no case changed since its publish',
      (n) => `${n} case(s) changed since the publish: publish again`,
      'warn',
    ),
  );
  checks.push(
    check(
      'automated',
      'Automation linked',
      rows.filter((row) => row.kind !== 'manual' && row.specs.length === 0).map((row) => row.id),
      'every automated case links its spec',
      (n) => `${n} automated case(s) without a spec`,
      'warn',
    ),
  );

  // coverage: every capability a ticket touches has at least one case in scope
  if (input.tickets) {
    const touched = new Set(tickets.flatMap((ticket) => ticket.capabilities));
    const covered = new Set(rows.map((row) => `${row.project}/${row.capability}`));
    checks.push(
      check(
        'coverage',
        'Requirements covered',
        [...touched].filter((key) => !covered.has(key)),
        `every capability the tickets touch has a case in scope`,
        (n) => `${n} capability(ies) of the tickets have no case in scope`,
      ),
    );
    const unmapped = tickets.filter((ticket) => ticket.capabilities.length === 0).map((ticket) => ticket.key);
    if (unmapped.length) {
      checks.push({
        id: 'unmapped',
        title: 'Tickets mapped',
        status: 'warn',
        detail: `${unmapped.length} ticket(s) touch no capability – give them a component or label from capabilities.yml`,
        items: unmapped,
      });
    }
    checks.push(
      check(
        'tickets-done',
        'Tickets done',
        tickets.filter((ticket) => !ticket.done).map((ticket) => `${ticket.key} (${ticket.status})`),
        'every ticket of the fix version is done',
        (n) => `${n} ticket(s) are not done`,
        'warn',
      ),
    );
  } else {
    checks.push(skipped('coverage', 'Requirements covered', 'Jira is not connected – see Connections'));
  }

  if (input.octane && !input.octane.error) {
    const published = rows.filter((row) => row.octane);
    checks.push(
      check(
        'octane-runs',
        'Last Octane run passed',
        published
          .filter((row) => !row.octaneRun || !passed(row.octaneRun.status))
          .map((row) => `${row.id} (${row.octaneRun?.status ?? 'no run'})`),
        `the last run of every published case passed`,
        (n) => `${n} case(s) without a passed last run in Octane`,
      ),
    );
    const defects = rows.flatMap((row) => row.defects.map((defect) => ({ row, defect })));
    const blocking = defects.filter(({ defect }) => defect.blocking);
    checks.push(
      blocking.length
        ? {
            id: 'defects',
            title: 'No blocking defects',
            status: 'fail',
            detail: `${blocking.length} open blocking defect(s)`,
            items: blocking.map(
              ({ row, defect }) =>
                `${defect.id} ${defect.name} (${defect.severity}, ${defect.phase}) – ${row.id}`,
            ),
          }
        : defects.length
          ? {
              id: 'defects',
              title: 'No blocking defects',
              status: 'warn',
              detail: `${defects.length} open defect(s), none blocking`,
              items: defects.map(
                ({ row, defect }) =>
                  `${defect.id} ${defect.name} (${defect.severity ?? '–'}, ${defect.phase}) – ${row.id}`,
              ),
            }
          : {
              id: 'defects',
              title: 'No blocking defects',
              status: 'pass',
              detail: 'no open defect on the cases',
              items: [],
            },
    );
  } else {
    const why = input.octane?.error ?? 'Octane is not connected – see Connections';
    checks.push(skipped('octane-runs', 'Last Octane run passed', why));
    checks.push(skipped('defects', 'No blocking defects', why));
  }

  if (input.jenkins && !input.jenkins.error && input.jenkins.build) {
    const { build, summary, job } = input.jenkins;
    const counts = summary
      ? ` – ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped`
      : '';
    checks.push({
      id: 'jenkins',
      title: 'Jenkins regression green',
      status: build.status === 'success' ? 'pass' : 'fail',
      detail: `${job} #${build.number}: ${build.status}${counts}`,
      items: build.status === 'success' ? [] : [build.url],
    });
  } else {
    checks.push(
      skipped(
        'jenkins',
        'Jenkins regression green',
        input.jenkins?.error ??
          (input.jenkins
            ? `${input.jenkins.job}: no finished build`
            : 'Jenkins is not connected – see Connections'),
      ),
    );
  }

  const failedLocally = rows
    .filter((row) => row.local?.status === 'failed')
    .map((row) => `${row.id} (${row.local!.stage})`);
  checks.push(
    check(
      'local',
      'Last local run',
      failedLocally,
      'no case failed in its last local run',
      (n) => `${n} case(s) failed in their last local run`,
      'warn',
    ),
  );

  const verdict = checks.some((entry) => entry.status === 'fail')
    ? 'no-go'
    : checks.some((entry) => entry.status === 'skip')
      ? 'incomplete'
      : 'go';
  return { verdict, checks, rows, tickets };
}

const ICON: Record<GateStatus, string> = { pass: '✅', warn: '⚠️', fail: '❌', skip: '⏸️' };
const cell = (text: string) => text.replace(/\|/g, '\\|').replace(/\s+/g, ' ');

/** The gate as Markdown – for the acceptance meeting, a Confluence page or a Jira comment. */
export function gateMarkdown(release: Release, gate: GateResult, now = new Date()): string {
  const verdict = { go: 'GO', 'no-go': 'NO-GO', incomplete: 'INCOMPLETE – not every check could run' }[
    gate.verdict
  ];
  const lines = [
    `# Release ${release.version} – ${verdict}`,
    '',
    `Evaluated by COVA Studio on ${now.toISOString().slice(0, 16).replace('T', ' ')}` +
      `${release.stage ? `, stage ${release.stage}` : ''}${release.jira ? `, Jira ${release.jira}` : ''}.`,
    '',
    '## Checks',
    '',
    '| | Check | Result |',
    '| - | - | - |',
    ...gate.checks.map((entry) => `| ${ICON[entry.status]} | ${entry.title} | ${cell(entry.detail)} |`),
  ];
  const open = gate.checks.filter((entry) => entry.items.length && entry.status !== 'pass');
  if (open.length) {
    lines.push('', '## Open points', '');
    for (const entry of open) {
      lines.push(`- **${entry.title}**: ${entry.items.map(cell).join('; ')}`);
    }
  }
  lines.push(
    '',
    '## Test cases',
    '',
    '| Case | Title | Tickets | Octane | Last Octane run | Last local run | Defects |',
    '| - | - | - | - | - | - | - |',
    ...gate.rows.map(
      (row) =>
        `| ${row.id} | ${cell(row.title)} | ${row.tickets.join(', ') || '–'} | ${row.octane ?? '–'}${row.drift ? ' (changed)' : ''} | ` +
        `${row.octaneRun?.status ?? '–'} | ${row.local ? `${row.local.status} (${row.local.stage})` : '–'} | ` +
        `${row.defects.map((defect) => defect.id).join(', ') || '–'} |`,
    ),
    '',
  );
  return lines.join('\n');
}
