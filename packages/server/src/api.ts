import fs from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';

import type { AgentGroup } from '@comdirect-qa/cova-engine/commands/agent.js';
import type { EnvironmentSummary } from '@comdirect-qa/cova-engine/commands/env.js';
import type { DoctorItem } from '@comdirect-qa/cova-engine/commands/doctor.js';
import type { TestCase } from '@comdirect-qa/cova-engine/commands/list.js';
import type { FailedTest, RunSummary } from '@comdirect-qa/cova-engine/commands/summary.js';
import { isUserError } from '@comdirect-qa/cova-engine/output.js';
import { NotConnectedError } from '@comdirect-qa/cova-engine/quality/connections.js';
import type { BugDraft } from '@comdirect-qa/cova-engine/quality/failures.js';
import type { QualityServices } from './quality.js';
import type { HistoryEntry } from '@comdirect-qa/cova-engine/ui/history.js';
import type { PreviewRow } from '@comdirect-qa/cova-engine/ui/preview.js';
import type { ChatState } from './chat.js';
import type { EventHub } from './events.js';
import type { RepoFile, SavedFile } from './files.js';
import { HttpError, MAX_BODY, readJson, sendJson } from './http.js';
import type { SyncStatus } from './sync.js';
import { TaskBusy, type TaskInfo, type TaskSnapshot } from './tasks.js';

export { sendJson } from './http.js';

/** An agent the chat offers, e.g. `write` – Write tests. */
export interface AgentInfo {
  name: string;
  shortcut: string;
  title: string;
  hint: string;
  /** Test analysis (requirements, cases, Gherkin, exploration) or test automation (plans, specs, Screenplay). */
  group: AgentGroup;
  /** What to type to start it; undefined: nothing to ask. */
  ask?: string;
  /** Whether it works on a project (the reviewer works on the whole diff). */
  project: boolean;
}

/** What the start of the app needs: version, workspace and its projects, the last session. */
export interface SessionInfo {
  version: string;
  /** Folder name of the workspace root. */
  workspace: string;
  /** The workspace root – for "open in VS Code" links. */
  root: string;
  /** Set in the practice mode (`cova app --demo`): invented data, simulated services, recorded agents. */
  practice?: true;
  projects: Array<{ name: string; title?: string; description?: string; octane?: false }>;
  /** Project and stage of the last session (shared with the CLI wizards). */
  last: { project?: string; stage?: string; browsers?: string; tags?: string[] };
}

/** The last run of a project in a stage, as the results screen shows it. */
export interface RunInfo {
  project: string;
  stage: string;
  /** When the results were written (ms epoch). */
  finished: number;
  summary: Omit<RunSummary, 'failures'> & { failures: Array<FailedTest & { draft: BugDraft }> };
  reports: { serenity: boolean; playwright: boolean };
  /** The last runs of this project and stage, oldest first – the trend. */
  history: HistoryEntry[];
}

/** The tests of a project, its browsers and tags (from `playwright test --list`). */
export interface OverviewInfo {
  project: string;
  /** Absolute folder of the project – for links that open a file in VS Code. */
  root: string;
  browsers: string[];
  tags: Array<{ tag: string; count: number }>;
  /** The domains that have tests (docs/guide/domains.md). */
  domains: Array<{ name: string; title: string; count: number }>;
  tests: TestCase[];
}

/** The stages to choose from, without secrets. */
export interface StagesInfo {
  stages: EnvironmentSummary[];
  /** The project knows more stages by their name, e.g. `devxx, featxx, testxx`. */
  others?: string;
}

/** The checks of `cova doctor` and their verdict. */
export interface DoctorReport {
  items: DoctorItem[];
  problems: number;
  warnings: number;
}

/** What the API reads and does – injectable, so the server can be tested without a workspace. */
export interface StudioServices {
  session(): Promise<SessionInfo>;
  /** The stages of a project to choose from, or only `stage`; `undefined` for an unknown project. */
  stages(project: string, stage?: string): Promise<StagesInfo | undefined>;
  results(): Promise<RunInfo[]>;
  overview(project: string, refresh?: boolean): Promise<OverviewInfo>;
  preview(
    project: string,
    query: { stage?: string; browsers?: string; tags?: string[]; domains?: string[] },
  ): Promise<PreviewRow[]>;
  doctor(project: string, stage?: string, setup?: boolean): Promise<DoctorReport>;
  task(): TaskSnapshot;
  startRun(project: string, body: Record<string, unknown>): Promise<TaskInfo>;
  startDebug(project: string, body: Record<string, unknown>): Promise<TaskInfo>;
  stopTask(): boolean;
  openReport(project: string, body: Record<string, unknown>): Promise<{ stage: string }>;
  openTrace(project: string, body: Record<string, unknown>): Promise<void>;
  create(body: Record<string, unknown>): Promise<{ created: string[]; hint?: string }>;
  /** The agents the chat offers. */
  agents(): AgentInfo[];
  /** The open (or last) chat with an agent. */
  chat(): ChatState | null;
  startChat(body: Record<string, unknown>): ChatState;
  chatMessage(body: Record<string, unknown>): void;
  chatAnswer(body: Record<string, unknown>): void;
  chatCancel(): void;
  chatEnd(): ChatState | null;
  /** Markdown and YAML of the repository, and the pictures in reports; missing in tests that do not need them. */
  files?: FileServices;
  /** Sync of a tester's work to a ticket branch; missing in tests that do not need it. */
  sync?: SyncServices;
  /** Connections, test library, Jira tickets and Jenkins; missing in tests that do not need them. */
  quality?: QualityServices;
  /** The practice mode: `start` in the real Studio, `end` in the practice mode itself. */
  practice?: PracticeControl;
  /** Stops what the services started (runs, report servers, a chat) – when the server closes. */
  dispose?(): void | Promise<void>;
}

export interface PracticeControl {
  /** Opens the practice mode in a window of its own; `loginUrl` when Studio opens nothing (`--no-open`). */
  start?(): Promise<{ loginUrl?: string }>;
  end?(): void;
}

/** Files of the repository for the viewer and editor. */
export interface FileServices {
  read(file: unknown): RepoFile;
  save(body: Record<string, unknown>): SavedFile;
  /** A picture: its absolute path and content type. */
  raw(file: unknown): { absolute: string; type: string };
}

export interface SyncServices {
  status(): SyncStatus;
  /** `action`: `sync` (now), `enable`, `disable`, or `ticket` with `key` (switch to the branch `ticket/<key>`). */
  act(body: Record<string, unknown>): Promise<SyncStatus>;
  report(): Promise<{ report: string }>;
}

type Handler = (match: string[], request: IncomingMessage, url: URL) => Promise<unknown>;

/**
 * The routes of the API. Reads are GET, everything that starts or changes something is POST with a JSON body.
 *
 * | Route                                    | Does                                                     |
 * | ---------------------------------------- | -------------------------------------------------------- |
 * | `GET /api/session`                       | version, projects, last session                          |
 * | `GET /api/results`                       | last run per project × stage with its trend              |
 * | `GET /api/events`                        | server-sent events: the live state of the running task   |
 * | `GET /api/task`                          | the running (or last) task and its dashboard             |
 * | `GET /api/projects/<p>/stages`           | stages without secrets (`?stage=` one by its name)       |
 * | `GET /api/projects/<p>/overview`         | tests, browsers, tags (`?refresh=1` lists them again)    |
 * | `GET /api/projects/<p>/preview`          | how many tests a run would start (`?stage&browsers&tags&domains`) |
 * | `GET /api/projects/<p>/doctor`           | the checks of `cova doctor` (`?stage&setup=1`)           |
 * | `POST /api/projects/<p>/runs`            | start a run                                              |
 * | `POST /api/projects/<p>/debug`           | debug a test: headed browser, Playwright Inspector       |
 * | `POST /api/projects/<p>/reports`         | open the Serenity/JS or Playwright report of a stage     |
 * | `POST /api/projects/<p>/traces`          | open a trace in the trace viewer                         |
 * | `POST /api/task/stop`                    | stop the running task                                    |
 * | `POST /api/create`                       | new spec, stage or project                               |
 * | `GET  /api/agents`, `GET /api/chat`       | the agents, the open chat                                |
 * | `POST /api/chat`                         | start a chat with an agent (or generate library cases)   |
 * | `POST /api/chat/messages`                | the tester's next message                                |
 * | `POST /api/chat/answers`                 | allow/deny a step, answer a question                     |
 * | `POST /api/chat/cancel`, `/api/chat/end` | stop the turn, end the session                           |
 * | `GET /api/connections`                  | Jira, Octane, Jenkins, Confluence: settings, token set?  |
 * | `POST /api/connections[/test|/forget]`  | save settings and token, sign in, remove the token       |
 * | `GET /api/projects/<p>/library`         | the test library with drift and last local results       |
 * | `POST /api/projects/<p>/library/cases`  | new or changed case                                      |
 * | `POST /api/projects/<p>/library/publish`| publish a reviewed case to Octane                        |
 * | `GET /api/projects/<p>/insights`        | metrics, unstable tests, care of the library             |
 * | `POST /api/projects/<p>/quarantine`     | an unstable test out of the runs, or back in             |
 * | `GET /api/jira/versions`                | fix versions of a Jira project (`?project=`)            |
 * | `GET /api/jenkins`                      | builds of the regression job                             |
 * | `GET /api/tickets`                      | my Jira tickets with FA and progress (`?fixVersion=`)    |
 * | `GET /api/tickets/<key>`                | one ticket with its description and library cases        |
 * | `GET /api/files`, `POST /api/files`      | a Markdown/YAML file (`?path=`), save an edited qa/ file |
 * | `GET /api/files/raw`                     | a picture of a report (`?path=`)                         |
 * | `GET /api/sync`, `POST /api/sync`        | sync state; sync now, on/off, start work on a ticket     |
 * | `GET /api/sync/report`                   | what a developer needs to help with a paused sync        |
 * | `POST /api/practice/start`, `…/end`      | open the practice mode; end it (only in the mode itself) |
 */
function routes(services: StudioServices): Array<[string, RegExp, Handler]> {
  const project = (match: string[]) => decodeURIComponent(match[1]!);
  return [
    ['GET', /^\/api\/session$/, () => services.session()],
    ['GET', /^\/api\/results$/, () => services.results()],
    ['GET', /^\/api\/task$/, async () => services.task()],
    ['GET', /^\/api\/agents$/, async () => services.agents()],
    ['GET', /^\/api\/chat$/, async () => ({ chat: services.chat() })],
    ['POST', /^\/api\/chat$/, async (_m, r) => services.startChat(await readJson(r))],
    [
      'POST',
      /^\/api\/chat\/messages$/,
      async (_m, r) => {
        services.chatMessage(await readJson(r));
        return { sent: true };
      },
    ],
    [
      'POST',
      /^\/api\/chat\/answers$/,
      async (_m, r) => {
        services.chatAnswer(await readJson(r));
        return { answered: true };
      },
    ],
    [
      'POST',
      /^\/api\/chat\/cancel$/,
      async (_m, r) => {
        await readJson(r);
        services.chatCancel();
        return { cancelled: true };
      },
    ],
    [
      'POST',
      /^\/api\/chat\/end$/,
      async (_m, r) => {
        await readJson(r);
        return { chat: services.chatEnd() };
      },
    ],
    [
      'GET',
      /^\/api\/projects\/([^/]+)\/stages$/,
      async (match, _request, url) => {
        const stages = await services.stages(project(match), url.searchParams.get('stage') ?? undefined);
        if (!stages) {
          throw new HttpError(404, `Unknown project "${project(match)}".`);
        }
        return stages;
      },
    ],
    [
      'GET',
      /^\/api\/projects\/([^/]+)\/overview$/,
      (match, _request, url) => services.overview(project(match), url.searchParams.get('refresh') === '1'),
    ],
    [
      'GET',
      /^\/api\/projects\/([^/]+)\/preview$/,
      (match, _request, url) =>
        services.preview(project(match), {
          stage: url.searchParams.get('stage') ?? undefined,
          browsers: url.searchParams.get('browsers') || undefined,
          tags: (url.searchParams.get('tags') ?? '').split(',').filter(Boolean),
          domains: (url.searchParams.get('domains') ?? '').split(',').filter(Boolean),
        }),
    ],
    [
      'GET',
      /^\/api\/projects\/([^/]+)\/doctor$/,
      (match, _request, url) =>
        services.doctor(
          project(match),
          url.searchParams.get('stage') ?? undefined,
          url.searchParams.get('setup') === '1',
        ),
    ],
    [
      'POST',
      /^\/api\/projects\/([^/]+)\/runs$/,
      async (m, r) => services.startRun(project(m), await readJson(r)),
    ],
    [
      'POST',
      /^\/api\/projects\/([^/]+)\/debug$/,
      async (m, r) => services.startDebug(project(m), await readJson(r)),
    ],
    [
      'POST',
      /^\/api\/projects\/([^/]+)\/reports$/,
      async (m, r) => services.openReport(project(m), await readJson(r)),
    ],
    [
      'POST',
      /^\/api\/projects\/([^/]+)\/traces$/,
      async (m, r) => {
        await services.openTrace(project(m), await readJson(r));
        return { opened: true };
      },
    ],
    [
      'POST',
      /^\/api\/task\/stop$/,
      async (_m, r) => {
        await readJson(r);
        return { stopped: services.stopTask() };
      },
    ],
    ['POST', /^\/api\/create$/, async (_m, r) => services.create(await readJson(r))],
    ...(services.files ? fileRoutes(services.files) : []),
    ...(services.sync ? syncRoutes(services.sync) : []),
    ...(services.practice ? practiceRoutes(services.practice) : []),
    ...(services.quality ? qualityRoutes(services.quality) : []),
  ];
}

/** Largest body of a save: a Markdown file of up to 1 MB as JSON. */
const MAX_FILE_BODY = 2 * 1024 * 1024 + MAX_BODY;

function fileRoutes(files: FileServices): Array<[string, RegExp, Handler]> {
  return [
    ['GET', /^\/api\/files$/, async (_m, _r, url) => files.read(url.searchParams.get('path'))],
    ['POST', /^\/api\/files$/, async (_m, r) => files.save(await readJson(r, MAX_FILE_BODY))],
  ];
}

function syncRoutes(sync: SyncServices): Array<[string, RegExp, Handler]> {
  return [
    ['GET', /^\/api\/sync$/, async () => sync.status()],
    ['POST', /^\/api\/sync$/, async (_m, r) => sync.act(await readJson(r))],
    ['GET', /^\/api\/sync\/report$/, () => sync.report()],
  ];
}

function practiceRoutes({ start, end }: PracticeControl): Array<[string, RegExp, Handler]> {
  const routes: Array<[string, RegExp, Handler]> = [];
  if (start) {
    routes.push([
      'POST',
      /^\/api\/practice\/start$/,
      async (_m, r) => {
        await readJson(r);
        return start();
      },
    ]);
  }
  if (end) {
    routes.push([
      'POST',
      /^\/api\/practice\/end$/,
      async (_m, r) => {
        await readJson(r);
        end();
        return { ended: true };
      },
    ]);
  }
  return routes;
}

/** Sends a picture of the repository, e.g. a screenshot of an exploration report. */
function sendPicture(
  response: ServerResponse,
  files: FileServices,
  file: string | null,
  headers: Record<string, string>,
): void {
  let picture: { absolute: string; type: string };
  try {
    picture = files.raw(file);
  } catch (error) {
    if (error instanceof HttpError) {
      sendJson(response, error.status, { error: error.message }, headers);
      return;
    }
    throw error;
  }
  response.writeHead(200, { ...headers, 'Content-Type': picture.type, 'Cache-Control': 'no-store' });
  fs.createReadStream(picture.absolute).pipe(response);
}

function qualityRoutes(quality: QualityServices): Array<[string, RegExp, Handler]> {
  const project = (match: string[]) => decodeURIComponent(match[1]!);
  return [
    ['GET', /^\/api\/connections$/, () => quality.connections()],
    ['POST', /^\/api\/connections$/, async (_m, r) => quality.saveConnection(await readJson(r))],
    ['POST', /^\/api\/connections\/test$/, async (_m, r) => quality.testConnection(await readJson(r))],
    ['POST', /^\/api\/connections\/forget$/, async (_m, r) => quality.forgetConnection(await readJson(r))],
    ['GET', /^\/api\/projects\/([^/]+)\/library$/, (m) => quality.library(project(m))],
    [
      'POST',
      /^\/api\/projects\/([^/]+)\/library\/cases$/,
      async (m, r) => quality.saveCase(project(m), await readJson(r)),
    ],
    [
      'POST',
      /^\/api\/projects\/([^/]+)\/library\/publish$/,
      async (m, r) => quality.publishCase(project(m), await readJson(r)),
    ],
    ['GET', /^\/api\/projects\/([^/]+)\/insights$/, (m) => quality.insights(project(m))],
    [
      'POST',
      /^\/api\/projects\/([^/]+)\/quarantine$/,
      async (m, r) => quality.quarantine(project(m), await readJson(r)),
    ],
    [
      'GET',
      /^\/api\/jira\/versions$/,
      (_m, _r, url) => quality.fixVersions(url.searchParams.get('project') ?? undefined),
    ],
    [
      'GET',
      /^\/api\/tickets$/,
      (_m, _r, url) => {
        const fixVersion = url.searchParams.get('fixVersion');
        return quality.myTickets(fixVersion ? { fixVersion } : {});
      },
    ],
    ['GET', /^\/api\/tickets\/([^/]+)$/, (match) => quality.ticket(decodeURIComponent(match[1]!))],
    ['GET', /^\/api\/jenkins$/, () => quality.jenkins()],
  ];
}

/**
 * Answers a request below `/api/`. Returns `false` for a path that is not part of the API. Errors become JSON
 * answers: {@link HttpError} with its status, a `CliError` (a wrong name, a missing report …) as 400.
 */
export async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  context: { services: StudioServices; hub: EventHub; headers: Record<string, string> },
): Promise<boolean> {
  const url = new URL(request.url ?? '/', 'http://local');
  const { services, hub, headers } = context;
  const method = request.method ?? 'GET';

  if (url.pathname === '/api/events' && method === 'GET') {
    hub.subscribe(response, headers);
    return true;
  }
  if (url.pathname === '/api/files/raw' && method === 'GET' && services.files) {
    sendPicture(response, services.files, url.searchParams.get('path'), headers);
    return true;
  }
  const candidates = routes(services).filter(([, pattern]) => pattern.test(url.pathname));
  if (candidates.length === 0) {
    return false;
  }
  const route = candidates.find(([routeMethod]) => routeMethod === method);
  if (!route) {
    sendJson(response, 405, { error: `${method} is not supported here.` }, headers);
    return true;
  }
  try {
    const result = await route[2](route[1].exec(url.pathname)!, request, url);
    sendJson(response, method === 'POST' ? 202 : 200, result ?? {}, headers);
  } catch (error) {
    if (error instanceof HttpError) {
      sendJson(response, error.status, { error: error.message, ...error.extra }, headers);
    } else if (error instanceof TaskBusy) {
      sendJson(response, 409, { error: error.message, running: error.running }, headers);
    } else if (error instanceof NotConnectedError) {
      sendJson(response, 409, { error: error.message, connect: error.service }, headers);
    } else if (isUserError(error)) {
      // a remote tool (Jira, Octane, Jenkins, Confluence) that failed is a bad gateway, not a bad request
      const remote = ['IntegrationError', 'ConfluenceError'].includes(error.name);
      sendJson(response, remote ? 502 : 400, { error: error.message }, headers);
    } else {
      throw error;
    }
  }
  return true;
}
