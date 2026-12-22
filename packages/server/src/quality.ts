import {
  BUILT_IN_SECTIONS,
  type CaseKind,
  type CasePriority,
  type Required,
  type TestCaseDefinition,
} from '@comdirect-qa/cova-core/rules';
import type { Build, FixVersion, RequirementPage, TestSummary } from '@comdirect-qa/cova-integrations';

import {
  type Capability,
  type Domain,
  changedSincePublish,
  type LibraryCase,
  type LibraryScan,
  nextTestCaseId,
  scanLibrary,
} from '@comdirect-qa/cova-engine/commands/library.js';
import type { QaProblem } from '@comdirect-qa/cova-engine/commands/frontMatter.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import {
  Connections,
  type ConnectionsInfo,
  isConfigured,
  SERVICES,
  type Service,
} from '@comdirect-qa/cova-engine/quality/connections.js';
import { isJiraKey, isJiraProject } from '@comdirect-qa/cova-engine/quality/jiraKeys.js';
import { publishCase, type PublishResult } from '@comdirect-qa/cova-engine/quality/octane.js';
import { type CaseResult, caseResults } from '@comdirect-qa/cova-engine/quality/results.js';
import {
  type CaseDraft,
  saveCase,
  SaveCaseError,
  type SaveCaseFailure,
} from '@comdirect-qa/cova-engine/quality/saveCase.js';
import {
  type AutomationSuggestion,
  loadAutomationCriteria,
  pageIdOf,
  reviewClarified,
  screenplayCapabilities,
  suggestAutomation,
} from '@comdirect-qa/cova-engine/quality/automation.js';
import { type Insights, insights } from '@comdirect-qa/cova-engine/quality/insights.js';
import { quarantine, release } from '@comdirect-qa/cova-engine/quality/quarantine.js';
import { type MyTicket, myTicket, type TicketCase } from '@comdirect-qa/cova-engine/quality/tickets.js';
import { type ProjectInfo, usesOctane, type Workspace } from '@comdirect-qa/cova-engine/workspace.js';
import { HttpError, optionalString, requiredString, stringList } from './http.js';

/** A library case for the browser: its fields, whether it changed since its publish and its last local result. */
export interface LibraryCaseInfo extends LibraryCase {
  drift: boolean;
  local?: CaseResult;
}

/** The definition of a test case for the browser: values as JSON, checks stay on the server. */
export interface CaseDefinitionInfo {
  kinds: CaseKind[];
  priorities: CasePriority[];
  /** The project's own front matter fields. */
  fields: Array<{
    key: string;
    label: string;
    description?: string;
    list: boolean;
    values?: string[];
    required?: Required;
  }>;
  /** All sections in their order; the project's own ones have `own: true`. */
  sections: Array<{
    key: string;
    heading: string;
    description?: string;
    numbered: boolean;
    own: boolean;
    required?: Required;
  }>;
}

function definitionInfo({ kinds, priorities, fields, sections }: TestCaseDefinition): CaseDefinitionInfo {
  return {
    kinds,
    priorities,
    fields: fields.map(({ key, label, description, list, values, required }) => ({
      key,
      label: label ?? key,
      ...(description ? { description } : {}),
      list: list === true,
      ...(values ? { values } : {}),
      ...(required ? { required } : {}),
    })),
    sections: sections.map(({ key, heading, description, numbered, required }) => ({
      key,
      heading,
      ...(description ? { description } : {}),
      numbered: numbered === true,
      ...(required ? { required } : {}),
      own: !(BUILT_IN_SECTIONS as readonly string[]).includes(key),
    })),
  };
}

/** A map of texts or lists from the form, e.g. the project's own fields; undefined when it was not sent. */
function valueMap(body: Record<string, unknown>, key: string): Record<string, string | string[]> | undefined {
  const value = body[key];
  if (value === undefined) {
    return undefined;
  }
  const valid =
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.values(value).every(
      (entry) =>
        typeof entry === 'string' ||
        (Array.isArray(entry) && entry.every((item) => typeof item === 'string')),
    );
  if (!valid) {
    throw new HttpError(400, `${key} must be a map of texts or lists.`);
  }
  return value as Record<string, string | string[]>;
}

export interface LibraryInfo {
  project: string;
  exists: boolean;
  prefix: string;
  nextId: string;
  domains: Domain[];
  capabilities: Capability[];
  cases: LibraryCaseInfo[];
  /** What a test case of the project looks like (`testCase` in cova.rules.ts), for the form. */
  definition: CaseDefinitionInfo;
  problems: QaProblem[];
  /** `false`: the project is not connected to Octane, nothing is published. */
  usesOctane: boolean;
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
  /** The requirement review ended without open questions. */
  clarified: boolean;
  cases: Array<TicketCase & { project: string; drift: boolean; local?: CaseResult }>;
  /** Which cases to automate – scored by requirements/automation-criteria.md and cova.rules.ts; the tester decides. */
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
  /** Metrics, unstable tests and what the library needs. */
  insights(project: string): Promise<Insights>;
  /** Takes an unstable test out of the runs (`days`, `reason`), or back in (`release: true`). */
  quarantine(project: string, body: Record<string, unknown>): Promise<Insights>;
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

const SAVE_STATUS: Record<SaveCaseFailure, number> = { 'no-library': 409, 'unknown-case': 404, invalid: 400 };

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
    if (!(await isConfigured(connections, 'octane'))) {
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
      const link = usesOctane(project) ? await octaneLink() : undefined;
      return {
        project: project.name,
        exists: library.exists,
        prefix: library.prefix,
        nextId: nextTestCaseId(
          library.prefix,
          library.cases.map((testCase) => testCase.id),
        ),
        domains: library.domains,
        capabilities: library.capabilities,
        cases: library.cases.map((testCase) => ({
          ...testCase,
          drift: changedSincePublish(testCase),
          ...(results.get(testCase.id) ? { local: results.get(testCase.id) } : {}),
        })),
        definition: definitionInfo(library.definition),
        problems: library.problems,
        usesOctane: usesOctane(project),
        ...(link ? { octaneLink: link } : {}),
      };
    },

    async saveCase(name, body) {
      const project = find(name);
      const id = optionalString(body, 'id');
      const gherkin = optionalString(body, 'gherkin');
      const fields = valueMap(body, 'fields');
      const sections = valueMap(body, 'sections');
      const draft: CaseDraft = {
        ...(id ? { id } : {}),
        title: requiredString(body, 'title'),
        capability: requiredString(body, 'capability'),
        kind: requiredString(body, 'kind'),
        priority: requiredString(body, 'priority'),
        regression: body.regression === true,
        status: requiredString(body, 'status'),
        specs: stringList(body, 'specs'),
        tags: stringList(body, 'tags'),
        jira: stringList(body, 'jira'),
        preconditions: stringList(body, 'preconditions'),
        steps: stringList(body, 'steps'),
        expectedResults: stringList(body, 'expectedResults'),
        ...(gherkin ? { gherkin } : {}),
        ...(fields ? { fields } : {}),
        ...(sections
          ? {
              sections: Object.fromEntries(
                Object.entries(sections).map(([key, values]) => [key, [values].flat()]),
              ),
            }
          : {}),
      };
      try {
        return saveCase(project, draft);
      } catch (error) {
        throw error instanceof SaveCaseError
          ? new HttpError(SAVE_STATUS[error.reason], error.message)
          : error;
      }
    },

    async publishCase(name, body) {
      const project = find(name);
      if (!usesOctane(project)) {
        throw new HttpError(409, `${project.name} is not connected to Octane (package.json: cova.octane).`);
      }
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

    async insights(name) {
      return insights(find(name));
    },

    async quarantine(name, body) {
      const project = find(name);
      const test = requiredString(body, 'test');
      if (body.release === true) {
        release(project.root, test);
      } else {
        const jira = optionalString(body, 'jira');
        quarantine(project.root, {
          test,
          reason: requiredString(body, 'reason'),
          days: Number(body.days),
          ...(jira ? { jira } : {}),
        });
      }
      return insights(project);
    },

    async fixVersions(jiraProject) {
      const project = jiraProject?.trim() || connections.value('JIRA_PROJECT');
      if (!project || !isJiraProject(project)) {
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
      const cases = libraries().flatMap(({ library, info }) =>
        library.cases.map((testCase) => ({ ...testCase, usesOctane: usesOctane(info) })),
      );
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
      if (!isJiraKey(key)) {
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
      const all = projects.flatMap(({ project, library, info }) =>
        library.cases.map((testCase) => ({ ...testCase, project, usesOctane: usesOctane(info) })),
      );
      const mine = all.filter((testCase) => testCase.jira.includes(key) && testCase.status !== 'obsolete');
      const clarified = reviewClarified(root, [
        key,
        ...requirements.map((page) => pageIdOf(page.url)).filter((id): id is string => Boolean(id)),
      ]);
      const perProject = new Map(
        projects.map(({ project, info }) => [
          project,
          {
            screenplay: screenplayCapabilities(info.root),
            results: caseResults(info.root),
            criteria: loadAutomationCriteria(root, info.root),
          },
        ]),
      );
      const link = await octaneLink();
      return {
        ticket: myTicket(issue, requirements, all),
        description: issue.description,
        clarified,
        cases: mine.map((testCase) => {
          const local = perProject.get(testCase.project)?.results.get(testCase.id);
          return {
            ...testCase,
            drift: changedSincePublish(testCase),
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
            perProject.get(testCase.project)?.criteria,
          ),
        ),
        ...(link ? { octaneLink: link } : {}),
        ...(warning ? { warning } : {}),
      };
    },

    async jenkins() {
      const job = connections.value('JENKINS_JOB');
      if (!job || !(await isConfigured(connections, 'jenkins'))) {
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
