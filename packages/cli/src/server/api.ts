import type { IncomingMessage, ServerResponse } from 'node:http';

import type { EnvironmentSummary } from '../commands/env.js';
import type { DoctorItem } from '../commands/doctor.js';
import type { TestCase } from '../commands/list.js';
import type { RunSummary } from '../commands/summary.js';
import { CliError } from '../output.js';
import type { HistoryEntry } from '../ui/history.js';
import type { PreviewRow } from '../ui/preview.js';
import type { EventHub } from './events.js';
import { HttpError, readJson, sendJson } from './http.js';
import { TaskBusy, type TaskInfo, type TaskSnapshot } from './tasks.js';

export { sendJson } from './http.js';

/** What the start of the app needs: version, workspace and its projects, the last session. */
export interface SessionInfo {
  version: string;
  /** Folder name of the workspace root. */
  workspace: string;
  projects: Array<{ name: string; description?: string }>;
  /** Project and stage of the last session (shared with the terminal app). */
  last: { project?: string; stage?: string; browsers?: string; tags?: string[] };
}

/** The last run of a project in a stage, as the results screen shows it. */
export interface RunInfo {
  project: string;
  stage: string;
  /** When the results were written (ms epoch). */
  finished: number;
  summary: RunSummary;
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
  tests: TestCase[];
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
  /** The stages of a project, or `undefined` for an unknown project. */
  stages(project: string): Promise<EnvironmentSummary[] | undefined>;
  results(): Promise<RunInfo[]>;
  overview(project: string, refresh?: boolean): Promise<OverviewInfo>;
  preview(
    project: string,
    query: { stage?: string; browsers?: string; tags?: string[] },
  ): Promise<PreviewRow[]>;
  doctor(project: string, stage?: string, setup?: boolean): Promise<DoctorReport>;
  task(): TaskSnapshot;
  startRun(project: string, body: Record<string, unknown>): Promise<TaskInfo>;
  startDebug(project: string, body: Record<string, unknown>): Promise<TaskInfo>;
  stopTask(): boolean;
  openReport(project: string, body: Record<string, unknown>): Promise<{ stage: string }>;
  openTrace(project: string, body: Record<string, unknown>): Promise<void>;
  create(body: Record<string, unknown>): Promise<{ created: string[]; hint?: string }>;
  /** Stops what the services started (runs, report servers) – when the server closes. */
  dispose?(): void;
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
 * | `GET /api/projects/<p>/stages`           | stages without secrets                                   |
 * | `GET /api/projects/<p>/overview`         | tests, browsers, tags (`?refresh=1` lists them again)    |
 * | `GET /api/projects/<p>/preview`          | how many tests a run would start (`?stage&browsers&tags`) |
 * | `GET /api/projects/<p>/doctor`           | the checks of `cova doctor` (`?stage&setup=1`)           |
 * | `POST /api/projects/<p>/runs`            | start a run                                              |
 * | `POST /api/projects/<p>/debug`           | debug a test: headed browser, Playwright Inspector       |
 * | `POST /api/projects/<p>/reports`         | open the Serenity/JS or Playwright report of a stage     |
 * | `POST /api/projects/<p>/traces`          | open a trace in the trace viewer                         |
 * | `POST /api/task/stop`                    | stop the running task                                    |
 * | `POST /api/create`                       | new spec, stage or project                               |
 */
function routes(services: StudioServices): Array<[string, RegExp, Handler]> {
  const project = (match: string[]) => decodeURIComponent(match[1]!);
  return [
    ['GET', /^\/api\/session$/, () => services.session()],
    ['GET', /^\/api\/results$/, () => services.results()],
    ['GET', /^\/api\/task$/, async () => services.task()],
    [
      'GET',
      /^\/api\/projects\/([^/]+)\/stages$/,
      async (match) => {
        const stages = await services.stages(project(match));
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
    } else if (error instanceof CliError) {
      sendJson(response, 400, { error: error.message }, headers);
    } else {
      throw error;
    }
  }
  return true;
}
