import fs from 'node:fs';
import path from 'node:path';

import type { Build, FixVersion, RequirementPage, TestSummary } from '@comdirect-qa/cova-integrations';

import {
  type Capability,
  type LibraryCase,
  type LibraryScan,
  nextTestCaseId,
  parseSpecLink,
  parseTestCase,
  renderTestCase,
  scanLibrary,
  TEST_CASE_KINDS,
  TEST_CASE_PRIORITIES,
  TEST_CASE_STATUSES,
  type TestCase,
} from '@comdirect-qa/cova-engine/commands/library.js';
import type { QaProblem } from '@comdirect-qa/cova-engine/commands/frontMatter.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import {
  Connections,
  type ConnectionsInfo,
  SERVICES,
  type Service,
} from '@comdirect-qa/cova-engine/quality/connections.js';
import { publishCase, type PublishResult } from '@comdirect-qa/cova-engine/quality/octane.js';
import { type CaseResult, caseResults } from '@comdirect-qa/cova-engine/quality/results.js';
import {
  type AutomationSuggestion,
  loadAutomationCriteria,
  pageIdOf,
  reviewClarified,
  screenplayCapabilities,
  suggestAutomation,
} from '@comdirect-qa/cova-engine/quality/automation.js';
import { type MyTicket, myTicket } from '@comdirect-qa/cova-engine/quality/tickets.js';
import type { ProjectInfo, Workspace } from '@comdirect-qa/cova-engine/workspace.js';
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

/** The services behind the quality screens: connections, test library, Jira tickets, Jenkins. */
export interface QualityServices {
  connections(): Promise<ConnectionsInfo>;
  saveConnection(body: Record<string, unknown>): Promise<ConnectionsInfo>;
  testConnection(body: Record<string, unknown>): Promise<{ message: string }>;
  forgetConnection(body: Record<string, unknown>): Promise<ConnectionsInfo>;
  library(project: string): Promise<LibraryInfo>;
  saveCase(project: string, body: Record<string, unknown>): Promise<{ id: string; file: string }>;
  publishCase(project: string, body: Record<string, unknown>): Promise<PublishResult>;
  fixVersions(jiraProject?: string): Promise<{ project: string; versions: FixVersion[] }>;
  jenkins(): Promise<JenkinsInfo>;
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

  const libraries = (): Array<{ project: string; library: LibraryScan; info: ProjectInfo }> =>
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

    async fixVersions(jiraProject) {
      const project = jiraProject?.trim() || connections.value('JIRA_PROJECT');
      if (!project || !/^[A-Z][A-Z0-9_]*$/.test(project)) {
        throw new HttpError(400, 'Name the Jira project key, e.g. SHOP.');
      }
      const versions = await (await connections.jira()).fixVersions(project);
      return { project, versions: versions.filter((version) => !version.archived) };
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
