import fs from 'node:fs';
import path from 'node:path';

import { type JiraIssue, OCTANE_TEST_FIELDS, type RequirementPage } from '@comdirect-qa/cova-integrations';
import { parsePageRef } from '@comdirect-qa/cova-confluence';

import type { DoctorCheck, DoctorItem } from '../commands/doctor.js';
import type { Connections, Service } from './connections.js';

/**
 * `cova doctor --work`: what COVA assumes about the company's systems, checked one by one where they can be reached.
 * It only reads – nothing is created or changed in Jira, Confluence, Octane or Jenkins.
 */

/** Name of the Jira user field of the test lead when the connection names none. */
export const DEFAULT_TEST_LEAD_FIELD = 'Test-Verantwortlicher';
/** Tickets whose epic is looked up to find a requirement page. */
const EPICS_TO_TRY = 5;
const MARK = 'TODO(work PC)';

type Section = Extract<DoctorItem, { kind: 'section' }>;

const ok = (message: string, detail?: string): DoctorCheck => ({
  status: 'ok',
  message,
  ...(detail ? { detail } : {}),
});
const warn = (message: string, hint: string): DoctorCheck => ({ status: 'warn', message, hint });
const fail = (message: string, hint: string): DoctorCheck => ({ status: 'fail', message, hint });

/** Runs one check; an error of the system becomes a problem with its message, and the next check still runs. */
async function attempt(
  name: string,
  hint: string,
  check: () => Promise<DoctorCheck[]>,
): Promise<DoctorCheck[]> {
  try {
    return await check();
  } catch (error) {
    return [fail(`${name}: ${(error as Error).message}`, hint)];
  }
}

/** Signs in; without it, nothing else about the service can be checked. */
async function signIn(connections: Connections, service: Service): Promise<DoctorCheck> {
  try {
    return ok(`Connected: ${await connections.test(service)}`);
  } catch (error) {
    return fail(
      `Not connected: ${(error as Error).message}`,
      'COVA Studio → Connections: address and your token, then "Test".',
    );
  }
}

async function jiraChecks(
  connections: Connections,
  found: (page: RequirementPage) => void,
): Promise<DoctorCheck[]> {
  const signedIn = await signIn(connections, 'jira');
  if (signedIn.status !== 'ok') {
    return [signedIn];
  }
  const jira = await connections.jira();
  const field = connections.value('JIRA_TEST_LEAD_FIELD')?.trim() || DEFAULT_TEST_LEAD_FIELD;
  const project = connections.value('JIRA_PROJECT')?.trim();
  let tickets: JiraIssue[] = [];
  return [
    signedIn,
    ...(await attempt('Fields', 'Your token needs the right to read Jira fields.', async () => {
      const names = await jira.fieldNames();
      return names.includes(field)
        ? [ok(`The user field "${field}" exists`)]
        : [
            fail(
              `Jira has no field "${field}"`,
              `Enter its exact name under Connections → Jira.${similar(field, names)}`,
            ),
          ];
    })),
    ...(await attempt(
      'My tickets',
      'Jira does not accept the search – check the name of the field.',
      async () => {
        tickets = await jira.myTickets({ testLeadField: field, ...(project ? { projectKey: project } : {}) });
        return [
          tickets.length > 0
            ? ok(`${tickets.length} open ${tickets.length === 1 ? 'ticket' : 'tickets'} of yours`)
            : warn('No open ticket of yours', `Assign yourself one, or put your name into "${field}".`),
        ];
      },
    )),
    ...(await attempt('Business requirement', 'Your token needs the right to read links.', async () => {
      const epics = [...new Set(tickets.flatMap(({ epic }) => (epic ? [epic] : [])))].slice(0, EPICS_TO_TRY);
      if (epics.length === 0) {
        return tickets.length === 0
          ? []
          : [
              warn(
                'None of your tickets has an epic',
                'COVA finds the FA through the Confluence links of the epic.',
              ),
            ];
      }
      for (const epic of epics) {
        const [page] = await jira.requirementPages(epic);
        if (page) {
          found(page);
          return [ok(`The FA is found through the epic ${epic}`, page.title)];
        }
      }
      return [
        warn(
          `No Confluence page at the epics ${epics.join(', ')}`,
          'If your teams link the FA in another place, tell the COVA team where.',
        ),
      ];
    })),
    ...(project
      ? await attempt(`Project ${project}`, 'Check the project key under Connections → Jira.', async () => {
          const open = (await jira.fixVersions(project)).filter(
            ({ released, archived }) => !released && !archived,
          );
          return [
            open.length > 0
              ? ok(`Project ${project} has ${open.length} open fix versions`)
              : warn(`Project ${project} has no open fix version`, 'The filter by release stays empty.'),
          ];
        })
      : []),
  ];
}

/** ` Similar names: …` – names of fields that share a word with the wanted one. */
function similar(field: string, names: string[]): string {
  const words = field
    .toLowerCase()
    .split(/[^\p{L}]+/u)
    .filter((word) => word.length > 3);
  const close = names.filter((name) => words.some((word) => name.toLowerCase().includes(word))).slice(0, 5);
  return close.length > 0 ? ` Similar names: ${close.join(', ')}.` : '';
}

async function confluenceChecks(connections: Connections, page?: RequirementPage): Promise<DoctorCheck[]> {
  const signedIn = await signIn(connections, 'confluence');
  if (signedIn.status !== 'ok' || !page) {
    return [signedIn];
  }
  return [
    signedIn,
    ...(await attempt('FA', 'Open the page in the browser: can you read it there?', async () => {
      const { title } = await (await connections.confluence()).getPage(parsePageRef(page.url));
      return [ok('The page of the FA can be read', title)];
    })),
  ];
}

async function octaneChecks(connections: Connections): Promise<DoctorCheck[]> {
  const signedIn = await signIn(connections, 'octane');
  if (signedIn.status !== 'ok') {
    return [signedIn];
  }
  const octane = await connections.octane();
  try {
    const checks = [signedIn];
    for (const kind of ['manual', 'automated'] as const) {
      const name = kind === 'manual' ? 'Manual tests' : 'Automated tests';
      checks.push(
        ...(await attempt(name, 'The API key needs the role to read the settings of tests.', async () => {
          const fields = await octane.testFields(kind);
          const names = new Set(fields.map((field) => field.name));
          const missing = OCTANE_TEST_FIELDS[kind].filter((field) => !names.has(field));
          const unknown = fields.filter(
            (field) => field.required && field.editable && !OCTANE_TEST_FIELDS[kind].includes(field.name),
          );
          return [
            missing.length === 0
              ? ok(`${name} have every field COVA writes`)
              : fail(
                  `${name} lack ${missing.join(', ')}`,
                  'Tell the COVA team: publishing needs another field.',
                ),
            ...(unknown.length > 0
              ? [
                  warn(
                    `${name} demand more: ${unknown.map((field) => field.label).join(', ')}`,
                    'Publish one case: if Octane refuses it, COVA has to fill these fields, too.',
                  ),
                ]
              : []),
          ];
        })),
      );
    }
    return checks;
  } finally {
    await octane.signOut().catch(() => undefined);
  }
}

async function jenkinsChecks(connections: Connections): Promise<DoctorCheck[]> {
  const signedIn = await signIn(connections, 'jenkins');
  if (signedIn.status !== 'ok') {
    return [signedIn];
  }
  const job = connections.value('JENKINS_JOB')?.trim();
  if (!job) {
    return [
      signedIn,
      warn('No regression job chosen', 'Enter it under Connections → Jenkins, e.g. cova/main.'),
    ];
  }
  const jenkins = await connections.jenkins();
  return [
    signedIn,
    ...(await attempt(
      `Job ${job}`,
      'Folders and branches belong to the name, e.g. qa/cova/main.',
      async () => {
        const last = (await jenkins.builds(job, 10)).find(({ status }) => status !== 'running');
        if (!last) {
          return [warn(`Job ${job} has no finished build`, 'Start it once.')];
        }
        const summary = await jenkins.testSummary(job, last.number);
        return [
          ok(`Job ${job} is there`, `last build #${last.number}: ${last.status}`),
          summary
            ? ok('It publishes test results', `${summary.passed + summary.failed + summary.skipped} tests`)
            : warn('Its last build has no test results', 'The pipeline has to publish target/*/junit/*.xml.'),
        ];
      },
    )),
  ];
}

/** Files that still wait for something only the work PC can answer. */
export function openMarks(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    if (!fs.existsSync(dir)) {
      return;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!['node_modules', 'dist', 'target', 'coverage'].includes(entry.name)) {
          walk(file);
        }
      } else if (/\.(ts|md)$/.test(entry.name) && fs.readFileSync(file, 'utf8').includes(MARK)) {
        files.push(path.relative(root, file).split(path.sep).join('/'));
      }
    }
  };
  walk(path.join(root, 'projects'));
  walk(path.join(root, 'packages', 'comdirect', 'src'));
  return files.sort();
}

/** The sections of `cova doctor --work`, as they get ready. */
export async function* workChecks(root: string, connections: Connections): AsyncGenerator<Section> {
  let page: RequirementPage | undefined;
  const section = (title: string, checks: DoctorCheck[]): Section => ({ kind: 'section', title, checks });
  yield section('Jira', await jiraChecks(connections, (found) => (page = found)));
  yield section('Confluence', await confluenceChecks(connections, page));
  yield section('ALM Octane', await octaneChecks(connections));
  yield section('Jenkins', await jenkinsChecks(connections));
  const marks = openMarks(root);
  yield section(
    'Repository',
    marks.length === 0
      ? [ok('Nothing waits for the work PC any more')]
      : marks.map((file) => warn(file, `Search for ${MARK} in it.`)),
  );
}
