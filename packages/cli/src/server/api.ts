import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

import { type EnvironmentSummary, projectEnvironments } from '../commands/env.js';
import type { RunSummary } from '../commands/summary.js';
import { collectRuns } from '../tui/results/model.js';
import { readMemory } from '../ui/memory.js';
import type { Workspace } from '../workspace.js';
import type { EventHub } from './events.js';

/** What the start of the app needs: version, workspace and its projects, the last session. */
export interface SessionInfo {
  version: string;
  /** Folder name of the workspace root. */
  workspace: string;
  projects: Array<{ name: string; description?: string }>;
  /** Project and stage of the last session (shared with the terminal app). */
  last: { project?: string; stage?: string };
}

/** The last run of a project in a stage, as the results screen shows it. */
export interface RunInfo {
  project: string;
  stage: string;
  /** When the results were written (ms epoch). */
  finished: number;
  summary: RunSummary;
  reports: { serenity: boolean; playwright: boolean };
}

/** What the API reads and does – injectable, so the server can be tested without a workspace. */
export interface StudioServices {
  session(): Promise<SessionInfo>;
  /** The stages of a project, or `undefined` for an unknown project. */
  stages(project: string): Promise<EnvironmentSummary[] | undefined>;
  results(): Promise<RunInfo[]>;
}

/** The services on top of a real workspace, reusing the modules of the CLI. */
export function workspaceServices(workspace: Workspace, version: string): StudioServices {
  const find = (name: string) => workspace.projects.find((project) => project.name === name);
  return {
    session: async () => ({
      version,
      workspace: path.basename(workspace.root),
      projects: workspace.projects.map(({ name, description }) => ({
        name,
        ...(description ? { description } : {}),
      })),
      last: readMemory(workspace.root).session ?? {},
    }),
    stages: async (name) => {
      const project = find(name);
      return project ? projectEnvironments(project) : undefined;
    },
    results: async () =>
      collectRuns(workspace.projects).map((run) => ({
        project: run.project.name,
        stage: run.stage,
        finished: run.finished,
        summary: run.summary,
        reports: run.reports,
      })),
  };
}

/** Writes a JSON response. */
export function sendJson(
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  response.writeHead(status, {
    ...headers,
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  response.end(JSON.stringify(body));
}

/**
 * Answers a request below `/api/`. Returns `false` for a path that is not part of the API.
 *
 * | Method and path                  | Answer                                        |
 * | -------------------------------- | --------------------------------------------- |
 * | `GET /api/session`               | {@link SessionInfo}                           |
 * | `GET /api/projects/<p>/stages`   | the stages of a project (no secrets)          |
 * | `GET /api/results`               | {@link RunInfo} per project × stage           |
 * | `GET /api/events`                | server-sent events (runs, AI chat, …)         |
 */
export async function handleApi(
  request: IncomingMessage,
  response: ServerResponse,
  context: { services: StudioServices; hub: EventHub; headers: Record<string, string> },
): Promise<boolean> {
  const { pathname } = new URL(request.url ?? '/', 'http://local');
  const { services, hub, headers } = context;
  const method = request.method ?? 'GET';

  if (method !== 'GET') {
    sendJson(response, 405, { error: `${method} is not supported here.` }, headers);
    return true;
  }
  if (pathname === '/api/session') {
    sendJson(response, 200, await services.session(), headers);
    return true;
  }
  if (pathname === '/api/results') {
    sendJson(response, 200, await services.results(), headers);
    return true;
  }
  if (pathname === '/api/events') {
    hub.subscribe(response, headers);
    return true;
  }
  const stages = /^\/api\/projects\/([^/]+)\/stages$/.exec(pathname);
  if (stages) {
    const result = await services.stages(decodeURIComponent(stages[1]!));
    if (result) {
      sendJson(response, 200, result, headers);
    } else {
      sendJson(response, 404, { error: `Unknown project "${stages[1]}".` }, headers);
    }
    return true;
  }
  return false;
}
