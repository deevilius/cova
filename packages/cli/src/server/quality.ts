import fs from 'node:fs';
import path from 'node:path';

import type {
  Build,
  FixVersion,
  JiraIssue,
  OctaneDefect,
  RequirementPage,
  OctaneRun,
  TestSummary,
} from '@comdirect-qa/cova-integrations';

import {
  type Capability,
  type LibraryCase,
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
import type { QaProblem } from '../commands/frontMatter.js';
import { CliError } from '../output.js';
import { Connections, type ConnectionsInfo, SERVICES, type Service } from '../quality/connections.js';
import { type ManualCase, manualCounts, type ManualState, manualWorklist } from '../quality/manual.js';
import { publishCase, type PublishResult } from '../quality/octane.js';
import {
  evaluateGate,
  gateMarkdown,
  type GateResult,
  type ProjectLibrary,
  type Release,
  type ReleaseFile,
  scanReleases,
  type ScopeSuggestion,
  suggestScope,
  writeRelease,
} from '../quality/release.js';
import { type CaseResult, caseResults } from '../quality/results.js';
import {
  type AutomationSuggestion,
  loadAutomationCriteria,
  pageIdOf,
  reviewClarified,
  screenplayCapabilities,
  suggestAutomation,
} from '../quality/automation.js';
import { type MyTicket, myTicket } from '../quality/tickets.js';
import type { ProjectInfo, Workspace } from '../workspace.js';
import { HttpError, optionalString, requiredString, stringList } from './http.js';

/** A library case for the browser: its fields, whether it changed since its publish and its last local result. */
export interface LibraryCaseInfo extends LibraryCase {
  drift: boolean;
  local?: CaseResult;
}

export interface LibraryInfo {
  project: string;
  exists: boolean;
  prefix: string;
  nextId: string;
  capabilities: Capability[];
  cases: LibraryCaseInfo[];
  problems: QaProblem[];
  /** Link to an Octane test: replace `{id}`; undefined while Octane is not set up. */
  octaneLink?: string;
}

export interface JenkinsInfo {
  job?: string;
  builds: Build[];
  summary?: TestSummary;
  error?: string;
}

/** The manual cases of a release or of the whole library with their Octane state on a stage. */
export interface ManualInfo {
  /** The release, or `library` for every manual case. */
  scope: string;
  stage?: string;
  octane: 'connected' | 'not connected';
  error?: string;
  cases: ManualCase[];
  counts: Record<ManualState, number>;
}

/** The tickets of the signed-in tester, as the start page of Studio shows them. */
export interface MyTicketsInfo {
  /** The user field that names the test lead. */
  field: string;
  project?: string;
  fixVersion?: string;
  tickets: MyTicket[];
  /** The tickets were found, but the Confluence pages of some epics could not be read. */
  warning?: string;
}

/** One ticket in its workspace: the ticket, its description and its library cases. */
export interface TicketDetail {
  ticket: MyTicket;
  /** The description in Jira wiki markup. */
  description: string;
  cases: Array<LibraryCase & { project: string; drift: boolean; local?: CaseResult }>;
  /** Which cases to automate – scored by requirements/automation-criteria.md; the tester decides. */
  automation: AutomationSuggestion[];
  /** Link to an Octane test: replace `{id}`; undefined while Octane is not set up. */
  octaneLink?: string;
  warning?: string;
}

/** Name of the Jira user field of the test lead when the connection names none. */
export const DEFAULT_TEST_LEAD_FIELD = 'Test-Verantwortlicher';

/** The services behind the quality screens: connections, test library, releases and their gate, Jenkins. */
export interface QualityServices {
  connections(): Promise<ConnectionsInfo>;
  saveConnection(body: Record<string, unknown>): Promise<ConnectionsInfo>;
  testConnection(body: Record<string, unknown>): Promise<{ message: string }>;
  forgetConnection(body: Record<string, unknown>): Promise<ConnectionsInfo>;
  library(project: string): Promise<LibraryInfo>;
  saveCase(project: string, body: Record<string, unknown>): Promise<{ id: string; file: string }>;
  publishCase(project: string, body: Record<string, unknown>): Promise<PublishResult>;
  releases(): Promise<{ releases: ReleaseFile[]; problems: QaProblem[] }>;
  fixVersions(jiraProject?: string): Promise<{ project: string; versions: FixVersion[] }>;
  suggestScope(body: Record<string, unknown>): Promise<ScopeSuggestion & { jira: string; version: string }>;
  saveRelease(body: Record<string, unknown>): Promise<{ file: string }>;
  gate(version: string): Promise<GateResult & { release: ReleaseFile; markdown: string }>;
  trace(): Promise<GateResult>;
  jenkins(): Promise<JenkinsInfo>;
  manual(query: { version?: string; stage?: string }): Promise<ManualInfo>;
  myTickets(query: { fixVersion?: string }): Promise<MyTicketsInfo>;
  ticket(key: string): Promise<TicketDetail>;
}

function serviceOf(body: Record<string, unknown>): Service {
  const service = requiredString(body, 'service');
  if (!(SERVICES as string[]).includes(service)) {
    throw new HttpError(400, `Unknown service "${service}" – one of ${SERVICES.join(', ')}.`);
  }
  return service as Service;
}

function lines(body: Record<string, unknown>, field: string): string[] {
  return stringList(body, field)
    .map((line) => line.trim())
    .filter(Boolean);
}

function oneOf<T extends string>(values: readonly T[], body: Record<string, unknown>, field: string): T {
  const value = requiredString(body, field);
  if (!(values as readonly string[]).includes(value)) {
    throw new HttpError(400, `${field} must be one of ${values.join(', ')}.`);
  }
  return value as T;
}

/** Runs `work` for every item, at most `limit` at a time. */
async function each<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        await work(items[next++]!);
      }
    }),
  );
}

/** "jira", "octane" … configured? Without asking the service. */
async function configured(connections: Connections, service: Service): Promise<boolean> {
  return (await connections.info()).services.some((state) => state.service === service && state.configured);
}

export function qualityServices(options: {
  root: string;
  workspace: () => Workspace;
  find: (name: string) => ProjectInfo;
  connections?: Connections;
}): QualityServices {
  const { root, workspace, find } = options;
  const connections = options.connections ?? new Connections({ root });

  const libraries = (): Array<ProjectLibrary & { info: ProjectInfo }> =>
    workspace().projects.map((info) => ({
      project: info.name,
      library: scanLibrary(info.root, info.name),
      info,
    }));

  const octaneLink = async (): Promise<string | undefined> => {
    if (!(await configured(connections, 'octane'))) {
      return undefined;
    }
    try {
      return (await connections.octane())
        .entityUrl('test', '{id}')
        .replace(encodeURIComponent('{id}'), '{id}');
    } catch {
      return undefined;
    }
  };

  const evaluate = async (release: Release): Promise<GateResult> => {
    const all = libraries();
    const byId = new Map<string, LibraryCase & { project: string }>();
    const local = new Map<string, CaseResult>();
    for (const { project, library, info } of all) {
      library.cases.forEach((testCase) => byId.set(testCase.id, { ...testCase, project }));
      for (const [id, result] of caseResults(info.root)) {
        local.set(id, result);
      }
    }
    const cases = release.cases.map((id) => byId.get(id)).filter((testCase) => testCase !== undefined);

    let tickets: JiraIssue[] | undefined;
    if (release.tickets.length && (await configured(connections, 'jira'))) {
      tickets = await (await connections.jira()).search(`key in (${release.tickets.join(',')}) ORDER BY key`);
    }

    let octane:
      | { runs: Map<string, OctaneRun | undefined>; defects: Map<string, OctaneDefect[]>; error?: string }
      | undefined;
    if (await configured(connections, 'octane')) {
      octane = { runs: new Map(), defects: new Map() };
      const client = await connections.octane();
      try {
        const ids = [
          ...new Set(cases.map((testCase) => testCase.octane).filter((id): id is string => Boolean(id))),
        ];
        await each(ids, 4, async (id) => {
          octane!.runs.set(id, (await client.latestRuns(id, 1))[0]);
          octane!.defects.set(id, await client.defectsOfTests([id]));
        });
      } catch (error) {
        octane.error = `Octane: ${(error as Error).message}`;
      } finally {
        await client.signOut().catch(() => undefined);
      }
    }

    let jenkins: { job: string; build?: Build; summary?: TestSummary; error?: string } | undefined;
    const job = connections.value('JENKINS_JOB');
    if (job && (await configured(connections, 'jenkins'))) {
      jenkins = { job };
      try {
        const client = await connections.jenkins();
        const build = (await client.builds(job, 10)).find((candidate) => candidate.status !== 'running');
        if (build) {
          jenkins.build = build;
          const summary = await client.testSummary(job, build.number);
          if (summary) {
            jenkins.summary = summary;
          }
        }
      } catch (error) {
        jenkins.error = `Jenkins: ${(error as Error).message}`;
      }
    }
    const confluenceUrl = connections.value('CONFLUENCE_URL');
    return evaluateGate({
      release,
      cases,
      libraries: all,
      local,
      ...(tickets ? { tickets } : {}),
      ...(octane ? { octane } : {}),
      ...(jenkins ? { jenkins } : {}),
      ...(confluenceUrl ? { confluenceUrl } : {}),
    });
  };

  return {
    connections: () => connections.info(),

    async saveConnection(body) {
      const service = serviceOf(body);
      const values = body.values ?? {};
      if (typeof values !== 'object' || Array.isArray(values)) {
        throw new HttpError(400, 'values must be a map of setting → value.');
      }
      const entries = Object.entries(values as Record<string, unknown>);
      if (entries.some(([, value]) => typeof value !== 'string')) {
        throw new HttpError(400, 'Every value must be text.');
      }
      await connections.save(
        service,
        Object.fromEntries(entries) as Record<string, string>,
        optionalString(body, 'secret'),
      );
      return connections.info();
    },

    async testConnection(body) {
      return { message: await connections.test(serviceOf(body)) };
    },

    async forgetConnection(body) {
      await connections.forget(serviceOf(body));
      return connections.info();
    },

    async library(name) {
      const project = find(name);
      const library = scanLibrary(project.root, project.name);
      const results = caseResults(project.root);
      const link = await octaneLink();
      return {
        project: project.name,
        exists: library.exists,
        prefix: library.prefix,
        nextId: nextTestCaseId(
          library.prefix,
          library.cases.map((testCase) => testCase.id),
        ),
        capabilities: library.capabilities,
        cases: library.cases.map((testCase) => ({
          ...testCase,
          drift: Boolean(testCase.octane && testCase.octaneHash && testCase.octaneHash !== testCase.hash),
          ...(results.get(testCase.id) ? { local: results.get(testCase.id) } : {}),
        })),
        problems: library.problems,
        ...(link ? { octaneLink: link } : {}),
      };
    },

    async saveCase(name, body) {
      const project = find(name);
      const library = scanLibrary(project.root, project.name);
      if (!library.exists) {
        throw new HttpError(409, `${project.name} has no test library (qa/library/capabilities.yml).`);
      }
      const id = optionalString(body, 'id');
      const existing = id ? library.cases.find((testCase) => testCase.id === id) : undefined;
      if (id && !existing) {
        throw new HttpError(404, `${id} is not in the library of ${project.name}.`);
      }
      const capability = requiredString(body, 'capability');
      if (!library.capabilities.some((entry) => entry.name === capability)) {
        throw new HttpError(400, `Unknown capability "${capability}" – add it to capabilities.yml first.`);
      }
      const status = oneOf(TEST_CASE_STATUSES, body, 'status');
      if (status === 'published' && !existing?.octane) {
        throw new HttpError(400, 'A case becomes published by "Publish to Octane", not by hand.');
      }
      const gherkin = optionalString(body, 'gherkin')?.trim();
      const testCase: TestCase = {
        id:
          existing?.id ??
          nextTestCaseId(
            library.prefix,
            library.cases.map((entry) => entry.id),
          ),
        title: requiredString(body, 'title').trim(),
        capability,
        kind: oneOf(TEST_CASE_KINDS, body, 'kind'),
        priority: oneOf(TEST_CASE_PRIORITIES, body, 'priority'),
        regression: body.regression === true,
        status,
        specs: lines(body, 'specs').map(parseSpecLink),
        ...(existing?.octane ? { octane: existing.octane } : {}),
        ...(existing?.octaneHash ? { octaneHash: existing.octaneHash } : {}),
        tags: lines(body, 'tags'),
        jira: lines(body, 'jira'),
        preconditions: lines(body, 'preconditions'),
        steps: lines(body, 'steps'),
        expectedResults: lines(body, 'expectedResults'),
        ...(gherkin ? { gherkin } : {}),
      };
      const text = renderTestCase(testCase);
      const errors = parseTestCase(text).problems.filter((problem) => problem.level === 'error');
      if (errors.length) {
        throw new HttpError(400, errors.map((problem) => problem.message).join('; '));
      }
      const relative = path.posix.join('qa', 'library', capability, `${testCase.id}.md`);
      const file = path.join(project.root, relative);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text);
      if (existing && existing.file !== relative) {
        fs.rmSync(path.join(project.root, existing.file), { force: true });
      }
      return { id: testCase.id, file: relative };
    },

    async publishCase(name, body) {
      const project = find(name);
      const id = requiredString(body, 'id');
      const testCase = scanLibrary(project.root, project.name).cases.find((entry) => entry.id === id);
      if (!testCase) {
        throw new HttpError(404, `${id} is not in the library of ${project.name}.`);
      }
      const octane = await connections.octane();
      try {
        return await publishCase(octane, project.root, project.name, testCase);
      } finally {
        await octane.signOut().catch(() => undefined);
      }
    },

    async releases() {
      return scanReleases(root);
    },

    async fixVersions(jiraProject) {
      const project = jiraProject?.trim() || connections.value('JIRA_PROJECT');
      if (!project || !/^[A-Z][A-Z0-9_]*$/.test(project)) {
        throw new HttpError(400, 'Name the Jira project key, e.g. SHOP.');
      }
      const versions = await (await connections.jira()).fixVersions(project);
      return { project, versions: versions.filter((version) => !version.archived) };
    },

    async suggestScope(body) {
      const jira = requiredString(body, 'jira');
      const version = requiredString(body, 'version');
      if (!/^[A-Z][A-Z0-9_]*$/.test(jira)) {
        throw new HttpError(400, 'jira must be a Jira project key, e.g. SHOP.');
      }
      const issues = await (await connections.jira()).issuesOfFixVersion(jira, version);
      return { ...suggestScope(issues, libraries()), jira, version };
    },

    async saveRelease(body) {
      const release: Release = {
        version: requiredString(body, 'version').trim(),
        ...(optionalString(body, 'jira') ? { jira: optionalString(body, 'jira') } : {}),
        ...(optionalString(body, 'stage') ? { stage: optionalString(body, 'stage') } : {}),
        ...(optionalString(body, 'notes') ? { notes: optionalString(body, 'notes') } : {}),
        created: optionalString(body, 'created') ?? new Date().toISOString().slice(0, 10),
        tickets: stringList(body, 'tickets'),
        cases: [...new Set(stringList(body, 'cases'))].sort(),
      };
      try {
        return { file: writeRelease(root, release) };
      } catch (error) {
        throw new HttpError(400, (error as Error).message);
      }
    },

    async gate(version) {
      const release = scanReleases(root).releases.find((entry) => entry.version === version);
      if (!release) {
        throw new HttpError(404, `No release ${version} in qa/releases/.`);
      }
      const gate = await evaluate(release);
      return { ...gate, release, markdown: gateMarkdown(release, gate) };
    },

    async trace() {
      const cases = libraries()
        .flatMap(({ library }) => library.cases)
        .filter((testCase) => testCase.status !== 'obsolete')
        .map((testCase) => testCase.id);
      return evaluate({ version: 'library', tickets: [], cases });
    },

    async myTickets(query) {
      const field = connections.value('JIRA_TEST_LEAD_FIELD')?.trim() || DEFAULT_TEST_LEAD_FIELD;
      const project = connections.value('JIRA_PROJECT')?.trim() || undefined;
      const fixVersion = query.fixVersion?.trim() || undefined;
      const jira = await connections.jira();
      const issues = await jira.myTickets({
        testLeadField: field,
        ...(project ? { projectKey: project } : {}),
        ...(fixVersion ? { fixVersion } : {}),
      });
      const pages = new Map<string, RequirementPage[]>();
      const failed: string[] = [];
      const epics = [
        ...new Set(issues.map((issue) => issue.epic).filter((epic): epic is string => Boolean(epic))),
      ];
      await each(epics, 4, async (epic) => {
        try {
          pages.set(epic, await jira.requirementPages(epic));
        } catch {
          failed.push(epic);
        }
      });
      const cases = libraries().flatMap(({ library }) => library.cases);
      return {
        field,
        ...(project ? { project } : {}),
        ...(fixVersion ? { fixVersion } : {}),
        tickets: issues.map((issue) => myTicket(issue, (issue.epic && pages.get(issue.epic)) || [], cases)),
        ...(failed.length
          ? { warning: `Could not read the Confluence links of ${failed.sort().join(', ')}.` }
          : {}),
      };
    },

    async ticket(key) {
      if (!/^[A-Z][A-Z0-9_]*-\d+$/.test(key)) {
        throw new HttpError(400, 'Name the ticket by its Jira key, e.g. SHOP-123.');
      }
      const jira = await connections.jira();
      const issue = await jira.ticket(key);
      let requirements: RequirementPage[] = [];
      let warning: string | undefined;
      if (issue.epic) {
        try {
          requirements = await jira.requirementPages(issue.epic);
        } catch (failure) {
          warning = `Could not read the Confluence links of ${issue.epic}: ${(failure as Error).message}`;
        }
      }
      const projects = libraries();
      const all = projects.flatMap(({ project, library }) =>
        library.cases.map((testCase) => ({ ...testCase, project })),
      );
      const mine = all.filter((testCase) => testCase.jira.includes(key) && testCase.status !== 'obsolete');
      const criteria = loadAutomationCriteria(root);
      const clarified = reviewClarified(root, [
        key,
        ...requirements.map((page) => pageIdOf(page.url)).filter((id): id is string => Boolean(id)),
      ]);
      const perProject = new Map(
        projects.map(({ project, info }) => [
          project,
          { screenplay: screenplayCapabilities(info.root), results: caseResults(info.root) },
        ]),
      );
      const link = await octaneLink();
      return {
        ticket: myTicket(issue, requirements, all),
        description: issue.description,
        cases: mine.map((testCase) => {
          const local = perProject.get(testCase.project)?.results.get(testCase.id);
          return {
            ...testCase,
            drift: Boolean(testCase.octane && testCase.octaneHash && testCase.octaneHash !== testCase.hash),
            ...(local ? { local } : {}),
          };
        }),
        automation: mine.map((testCase) =>
          suggestAutomation(
            testCase,
            {
              ...(issue.type ? { ticketType: issue.type } : {}),
              screenplay: perProject.get(testCase.project)?.screenplay ?? new Set(),
              clarified,
            },
            criteria,
          ),
        ),
        ...(link ? { octaneLink: link } : {}),
        ...(warning ? { warning } : {}),
      };
    },

    async manual(query) {
      let release: Release | undefined;
      if (query.version) {
        release = scanReleases(root).releases.find((entry) => entry.version === query.version);
        if (!release) {
          throw new HttpError(404, `No release ${query.version} in qa/releases/.`);
        }
      }
      const stage = query.stage?.trim() || release?.stage;
      if (stage && !/^[a-z0-9][a-z0-9-]*$/.test(stage)) {
        throw new HttpError(400, 'stage must be the name of a stage, e.g. abn.');
      }
      const scope = release ? new Set(release.cases) : undefined;
      const cases = libraries().flatMap(({ project, library }) =>
        library.cases
          .filter((testCase) => !scope || scope.has(testCase.id))
          .map((testCase) => ({ ...testCase, project })),
      );
      const manualIds = [
        ...new Set(
          cases
            .filter((testCase) => testCase.kind === 'manual' && testCase.status !== 'obsolete')
            .map((testCase) => testCase.octane)
            .filter((id): id is string => Boolean(id)),
        ),
      ];
      const info = {
        scope: release?.version ?? 'library',
        ...(stage ? { stage } : {}),
      };
      if (!(await configured(connections, 'octane'))) {
        const list = manualWorklist(cases, undefined, stage ? { stage } : {});
        return { ...info, octane: 'not connected', cases: list, counts: manualCounts(list) };
      }
      const client = await connections.octane();
      const runs = new Map<string, OctaneRun[]>();
      let error: string | undefined;
      try {
        await each(manualIds, 4, async (id) => {
          runs.set(id, await client.latestRuns(id, 10));
        });
      } catch (failure) {
        error = `Octane: ${(failure as Error).message}`;
      } finally {
        await client.signOut().catch(() => undefined);
      }
      const list = manualWorklist(cases, error ? undefined : runs, {
        ...(stage ? { stage } : {}),
        url: (type, id) => client.entityUrl(type, id),
      });
      return {
        ...info,
        octane: 'connected',
        ...(error ? { error } : {}),
        cases: list,
        counts: manualCounts(list),
      };
    },

    async jenkins() {
      const job = connections.value('JENKINS_JOB');
      if (!job || !(await configured(connections, 'jenkins'))) {
        return { builds: [], ...(job ? { job } : {}) };
      }
      try {
        const client = await connections.jenkins();
        const builds = await client.builds(job, 15);
        const last = builds.find((build) => build.status !== 'running');
        const summary = last ? await client.testSummary(job, last.number) : undefined;
        return { job, builds, ...(summary ? { summary } : {}) };
      } catch (error) {
        if (error instanceof CliError || (error as Error).name === 'IntegrationError') {
          return { job, builds: [], error: (error as Error).message };
        }
        throw error;
      }
    },
  };
}
