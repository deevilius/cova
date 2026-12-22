import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { findStudio } from '../src/app.js';
import type { StudioServices } from '../src/api.js';
import { EventHub, formatEvent } from '../src/events.js';
import {
  allowedHosts,
  checkRequest,
  readCookie,
  sameToken,
  cookieName,
  sessionCookie,
} from '../src/security.js';
import { resolveAppFile, startStudioServer, type StudioServer } from '../src/server.js';

const server = { port: 4310, token: 'secret-token' };
const host = '127.0.0.1:4310';
const cookie = `${cookieName(4310)}=secret-token`;

describe('checkRequest', () => {
  it('serves the API to the signed-in page of the server itself', () => {
    expect(checkRequest({ method: 'GET', url: '/api/session', host, cookie }, server)).toEqual({
      action: 'serve',
    });
    expect(
      checkRequest(
        {
          method: 'GET',
          url: '/api/session',
          host: 'localhost:4310',
          origin: 'http://localhost:4310',
          cookie,
        },
        server,
      ),
    ).toEqual({ action: 'serve' });
  });

  it('refuses a foreign Host header (DNS rebinding)', () => {
    expect(
      checkRequest({ method: 'GET', url: '/', host: 'evil.example:4310', cookie }, server),
    ).toMatchObject({
      action: 'reject',
      status: 421,
    });
    expect(checkRequest({ method: 'GET', url: '/', cookie }, server)).toMatchObject({ status: 421 });
    expect(checkRequest({ method: 'GET', url: '/', host: '127.0.0.1:9999', cookie }, server)).toMatchObject({
      status: 421,
    });
  });

  it('refuses requests from another origin', () => {
    expect(
      checkRequest(
        { method: 'GET', url: '/api/session', host, origin: 'https://evil.example', cookie },
        server,
      ),
    ).toMatchObject({ action: 'reject', status: 403 });
  });

  it('refuses the API without the session cookie, but lets the page load', () => {
    expect(checkRequest({ method: 'GET', url: '/api/session', host }, server)).toMatchObject({ status: 401 });
    expect(
      checkRequest({ method: 'GET', url: '/api/session', host, cookie: `${cookieName(4310)}=wrong` }, server),
    ).toMatchObject({ status: 401 });
    expect(checkRequest({ method: 'GET', url: '/results', host }, server)).toEqual({ action: 'serve' });
    expect(checkRequest({ method: 'POST', url: '/results', host }, server)).toMatchObject({ status: 401 });
  });

  it('signs in with the one-time link and drops the token from the address', () => {
    expect(checkRequest({ method: 'GET', url: '/results?token=secret-token&x=1', host }, server)).toEqual({
      action: 'login',
      location: '/results?x=1',
    });
    expect(checkRequest({ method: 'GET', url: '/?token=nope', host }, server)).toMatchObject({ status: 403 });
    expect(checkRequest({ method: 'POST', url: '/?token=secret-token', host }, server)).toMatchObject({
      status: 403,
    });
  });
});

describe('security helpers', () => {
  it('reads cookies, compares tokens and builds a strict cookie', () => {
    expect(readCookie('a=1; cova_session_1=abc=; b=2', cookieName(1))).toBe('abc=');
    expect(readCookie(undefined, cookieName(1))).toBeUndefined();
    expect(sameToken('abc', 'abc')).toBe(true);
    expect(sameToken('abd', 'abc')).toBe(false);
    expect(sameToken('ab', 'abc')).toBe(false);
    expect(sameToken(undefined, 'abc')).toBe(false);
    expect(sessionCookie('t', 1)).toBe('cova_session_1=t; HttpOnly; SameSite=Strict; Path=/');
    expect(allowedHosts(1)).toEqual(['127.0.0.1:1', 'localhost:1']);
  });

  it('formats server-sent events', () => {
    expect(formatEvent({ type: 'run', data: { a: 1 } })).toBe('event: run\ndata: {"a":1}\n\n');
  });
});

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-studio-'));
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<html>studio</html>');
  fs.writeFileSync(path.join(dir, 'assets', 'app.js'), 'console.log(1)');
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('resolveAppFile', () => {
  it('serves files, falls back to the app for routes and refuses paths outside', () => {
    expect(resolveAppFile(dir, '/assets/app.js')).toBe(path.join(dir, 'assets', 'app.js'));
    expect(resolveAppFile(dir, '/results')).toBe(path.join(dir, 'index.html'));
    expect(resolveAppFile(dir, '/')).toBe(path.join(dir, 'index.html'));
    expect(resolveAppFile(dir, '/assets/missing.js')).toBeUndefined();
    expect(resolveAppFile(dir, '/../secret.txt')).toBeUndefined();
    expect(resolveAppFile(dir, '/%E0%A4%A')).toBeUndefined();
  });
});

describe('findStudio', () => {
  it('finds the built app of the workspace', () => {
    const workspace = path.join(dir, 'ws');
    fs.mkdirSync(path.join(workspace, 'packages', 'studio', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(workspace, 'package.json'), JSON.stringify({ workspaces: ['packages/*'] }));
    fs.writeFileSync(path.join(workspace, 'packages', 'studio', 'dist', 'index.html'), '<html></html>');
    const found = findStudio(workspace);
    // the CLI package may carry its own bundle; otherwise the workspace build is used
    expect(found === path.join(workspace, 'packages', 'studio', 'dist') || found?.endsWith('studio')).toBe(
      true,
    );
  });
});

interface Answer {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: string;
}

function request(
  studio: StudioServer,
  urlPath: string,
  headers: Record<string, string> = {},
  method = 'GET',
  payload?: string,
): Promise<Answer> {
  const { port } = new URL(studio.url);
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: urlPath, method, headers: { host: `127.0.0.1:${port}`, ...headers } },
      (res) => {
        let body = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => {
          body += chunk;
          // an event stream stays open: answer with its first event, the server ends it on close()
          if (res.headers['content-type']?.startsWith('text/event-stream')) {
            resolve({ status: res.statusCode!, headers: res.headers, body });
          }
        });
        res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }));
      },
    );
    req.on('error', reject);
    req.end(payload);
  });
}

const signedInTo = (studio: StudioServer) => ({ cookie: `${cookieName(studio.port)}=tok` });

const services: StudioServices = {
  session: async () => ({
    version: '9.9.9',
    workspace: 'cova',
    root: '/cova',
    projects: [{ name: 'saucedemo' }],
    last: {},
  }),
  stages: async (name) => (name === 'saucedemo' ? { stages: [] } : undefined),
  results: async () => [],
  overview: async (project) => ({ project, root: '/x', browsers: [], tags: [], domains: [], tests: [] }),
  preview: async () => [],
  doctor: async () => ({ items: [], problems: 0, warnings: 0 }),
  task: () => ({ dashboard: { runs: [], log: [], partial: '', finished: false } }),
  startRun: () => Promise.reject(new Error('not here')),
  startDebug: () => Promise.reject(new Error('not here')),
  stopTask: () => false,
  openReport: async () => ({ stage: 'local' }),
  openTrace: async () => {},
  create: async () => ({ created: [] }),
  agents: () => [],
  chat: () => null,
  startChat: () => {
    throw new Error('not here');
  },
  chatMessage: () => {},
  chatAnswer: () => {},
  chatCancel: () => {},
  chatEnd: () => null,
};

describe('startStudioServer', () => {
  let studio: StudioServer;

  beforeEach(async () => {
    studio = await startStudioServer({ root: dir, services, token: 'tok' });
  });

  afterEach(async () => {
    await studio.close();
  });

  it('binds to 127.0.0.1 and prints a one-time login link', () => {
    expect(studio.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(studio.loginUrl).toBe(`${studio.url}/?token=tok`);
  });

  it('signs the browser in with a cookie and serves the API with it', async () => {
    const login = await request(studio, '/?token=tok');
    expect(login.status).toBe(303);
    expect(login.headers.location).toBe('/');
    expect(login.headers['set-cookie']?.[0]).toContain('HttpOnly');

    const session = await request(studio, '/api/session', signedInTo(studio));
    expect(session.status).toBe(200);
    expect(JSON.parse(session.body)).toMatchObject({ version: '9.9.9' });
    expect(session.headers['content-security-policy']).toContain("default-src 'self'");

    expect((await request(studio, '/api/projects/saucedemo/stages', signedInTo(studio))).status).toBe(200);
    expect((await request(studio, '/api/projects/nope/stages', signedInTo(studio))).status).toBe(404);
    expect(JSON.parse((await request(studio, '/api/results', signedInTo(studio))).body)).toEqual([]);
    expect((await request(studio, '/api/unknown', signedInTo(studio))).status).toBe(404);
    expect((await request(studio, '/api/session', signedInTo(studio), 'DELETE')).status).toBe(405);
  });

  it('refuses the API without the cookie and foreign hosts', async () => {
    expect((await request(studio, '/api/session')).status).toBe(401);
    expect((await request(studio, '/api/session', { host: 'evil.example' })).status).toBe(421);
  });

  it('serves the app and its assets', async () => {
    const page = await request(studio, '/results');
    expect(page.status).toBe(200);
    expect(page.body).toBe('<html>studio</html>');
    expect(page.headers['cache-control']).toBe('no-store');
    const asset = await request(studio, '/assets/app.js');
    expect(asset.headers['cache-control']).toContain('immutable');
    expect((await request(studio, '/assets/gone.js')).status).toBe(404);
  });

  it('streams events to the signed-in page', async () => {
    const stream = await request(studio, '/api/events', signedInTo(studio));
    expect(stream.headers['content-type']).toContain('text/event-stream');
    expect(stream.body).toContain('event: hello');
  });

  it('answers a failing service with 500', async () => {
    const failing = await startStudioServer({
      root: dir,
      services: { ...services, results: () => Promise.reject(new Error('boom')) },
      token: 'tok',
    });
    try {
      const answer = await request(failing, '/api/results', signedInTo(failing));
      expect(answer.status).toBe(500);
      expect(JSON.parse(answer.body)).toEqual({ error: 'boom' });
    } finally {
      await failing.close();
    }
  });

  it('names a port that is taken and creates no services then', async () => {
    const create = vi.fn(() => services);
    await expect(startStudioServer({ root: dir, services: create, port: studio.port })).rejects.toThrow(
      `Port ${studio.port} is taken`,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('reports bugs to the log and waits for running work, but not for ever', async () => {
    const onError = vi.fn();
    let ended = false;
    const start = (dispose: () => Promise<void>, graceMs?: number) =>
      startStudioServer({
        root: dir,
        services: { ...services, results: () => Promise.reject(new Error('boom')), dispose },
        token: 'tok',
        onError,
        graceMs,
      });
    const patient = await start(async () => {
      await new Promise((resolve) => setTimeout(resolve, 30));
      ended = true;
    });
    await request(patient, '/api/results?token_like=1', signedInTo(patient));
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'boom' }), 'GET /api/results');
    await patient.close();
    expect(ended).toBe(true);

    const stuck = await start(() => new Promise(() => {}), 20);
    await expect(stuck.close()).resolves.toBeUndefined();
  });
});

describe('EventHub', () => {
  it('counts and closes its streams', () => {
    const hub = new EventHub(10);
    expect(hub.size).toBe(0);
    hub.publish('nobody', {});
    hub.close();
  });
});

describe('workspaceServices', () => {
  it('reads projects, stages and results of a workspace with the CLI modules', async () => {
    const { workspaceServices } = await import('../src/services.js');
    const { findWorkspace } = await import('@comdirect-qa/cova-engine/workspace.js');
    const workspace = findWorkspace(import.meta.dirname)!;
    const live = workspaceServices(workspace, '1.2.3');

    const session = await live.session();
    expect(session.version).toBe('1.2.3');
    expect(session.projects.map((project) => project.name)).toContain('demo');
    expect(session.projects.find((project) => project.name === 'demo')).toMatchObject({
      title: 'Demoprojekt',
      octane: false,
    });
    expect(session.projects.find((project) => project.name === 'protrader')).toMatchObject({
      title: 'Comdirect Protrader',
    });

    const stages = await live.stages('demo');
    expect(stages?.stages.map((stage) => stage.name)).toContain('demo');
    expect(stages).not.toHaveProperty('others');
    expect(await live.stages('protrader', 'test77')).toMatchObject({
      stages: [{ name: 'test77', ai: 'auto' }],
      others: 'devxx, featxx, testxx',
    });
    await expect(live.stages('protrader', 'test7')).rejects.toMatchObject({ status: 404 });
    expect(JSON.stringify(stages)).not.toMatch(/password/i);
    expect(await live.stages('no-such-project')).toBeUndefined();

    const results = await live.results();
    expect(Array.isArray(results)).toBe(true);
    for (const run of results) {
      expect(typeof run.project).toBe('string');
      expect(Array.isArray(run.history)).toBe(true);
    }
    expect(live.task().task).toBeUndefined();
    expect(live.stopTask()).toBe(false);
    await expect(live.overview('no-such-project')).rejects.toMatchObject({ status: 404 });
    await expect(live.startRun('demo', { stage: 'nope' })).rejects.toMatchObject({ status: 404 });
    await expect(live.openTrace('demo', { trace: '../../package.json' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      live.create({ kind: 'spec', project: 'demo', specKind: 'bad', name: 'x' }),
    ).rejects.toMatchObject({ status: 400 });
    live.dispose?.();
  });
});

describe('the API of the cockpit', () => {
  let studio: StudioServer;
  let calls: Array<[string, unknown]>;
  let signedIn: Record<string, string>;

  const post = (urlPath: string, body: unknown, headers: Record<string, string> = {}) =>
    request(
      studio,
      urlPath,
      { ...signedIn, 'content-type': 'application/json', ...headers },
      'POST',
      typeof body === 'string' ? body : JSON.stringify(body),
    );

  beforeEach(async () => {
    calls = [];
    const { HttpError } = await import('../src/http.js');
    const { TaskBusy } = await import('../src/tasks.js');
    const { CliError } = await import('@comdirect-qa/cova-engine/output.js');
    const task = {
      id: 1,
      kind: 'run' as const,
      title: 'Run',
      project: 'saucedemo',
      status: 'running' as const,
      startedAt: 1,
    };
    studio = await startStudioServer({
      root: dir,
      token: 'tok',
      services: (hub) => ({
        ...services,
        overview: async (project, refresh) => {
          calls.push(['overview', { project, refresh }]);
          return { project, root: '/x', browsers: [], tags: [], domains: [], tests: [] };
        },
        preview: async (project, query) => {
          calls.push(['preview', { project, ...query }]);
          return [];
        },
        doctor: async (project, stage, setup) => {
          calls.push(['doctor', { project, stage, setup }]);
          return { items: [], problems: 0, warnings: 0 };
        },
        startRun: async (_project, body) => {
          if (body.stage === 'prod') {
            throw new HttpError(409, 'confirm', { production: 'prod' });
          }
          if (body.stage === 'busy') {
            throw new TaskBusy(task);
          }
          hub.publish('task', { task });
          return task;
        },
        startDebug: async () => {
          throw new CliError('no such test');
        },
        stopTask: () => true,
        openTrace: async (_project, body) => {
          calls.push(['trace', body]);
        },
        create: async (body) => ({ created: [String(body.name)] }),
        dispose: () => void calls.push(['dispose', undefined]),
      }),
    });
    signedIn = signedInTo(studio);
  });

  afterEach(async () => {
    await studio.close();
    expect(calls.at(-1)).toEqual(['dispose', undefined]);
  });

  it('reads overview, preview and setup checks with their query', async () => {
    expect((await request(studio, '/api/projects/saucedemo/overview?refresh=1', signedIn)).status).toBe(200);
    await request(
      studio,
      '/api/projects/saucedemo/preview?stage=local&browsers=chromium&tags=@smoke,@a11y&domains=trading',
      signedIn,
    );
    await request(studio, '/api/projects/saucedemo/doctor?stage=local&setup=1', signedIn);
    expect(calls).toEqual([
      ['overview', { project: 'saucedemo', refresh: true }],
      [
        'preview',
        {
          project: 'saucedemo',
          stage: 'local',
          browsers: 'chromium',
          tags: ['@smoke', '@a11y'],
          domains: ['trading'],
        },
      ],
      ['doctor', { project: 'saucedemo', stage: 'local', setup: true }],
    ]);
    expect(JSON.parse((await request(studio, '/api/task', signedIn)).body)).toHaveProperty('dashboard');
  });

  it('starts with 202 and maps errors to their status', async () => {
    const started = await post('/api/projects/saucedemo/runs', { stage: 'local' });
    expect(started.status).toBe(202);
    expect(JSON.parse(started.body)).toMatchObject({ title: 'Run' });

    const production = await post('/api/projects/saucedemo/runs', { stage: 'prod' });
    expect(production.status).toBe(409);
    expect(JSON.parse(production.body)).toEqual({ error: 'confirm', production: 'prod' });

    const busy = await post('/api/projects/saucedemo/runs', { stage: 'busy' });
    expect(busy.status).toBe(409);
    expect(JSON.parse(busy.body).running).toMatchObject({ id: 1 });

    expect((await post('/api/projects/saucedemo/debug', {})).status).toBe(400);
    expect(JSON.parse((await post('/api/task/stop', {})).body)).toEqual({ stopped: true });
    expect(JSON.parse((await post('/api/projects/saucedemo/traces', { trace: 'a.zip' })).body)).toEqual({
      opened: true,
    });
    expect(JSON.parse((await post('/api/create', { name: 'x' })).body)).toEqual({ created: ['x'] });
  });

  it('accepts only JSON objects as bodies', async () => {
    expect((await post('/api/task/stop', '{}', { 'content-type': 'text/plain' })).status).toBe(415);
    expect((await post('/api/task/stop', '{oops')).status).toBe(400);
    expect((await post('/api/task/stop', '[1]')).status).toBe(400);
    expect((await post('/api/task/stop', 'x'.repeat(70 * 1024))).status).toBe(413);
    expect((await request(studio, '/api/task/stop', signedIn)).status).toBe(405);
  });

  it('routes the chat', async () => {
    expect(JSON.parse((await request(studio, '/api/agents', signedIn)).body)).toEqual([]);
    expect(JSON.parse((await request(studio, '/api/chat', signedIn)).body)).toEqual({ chat: null });
    expect((await post('/api/chat', { agent: 'review' })).status).toBe(500);
    expect(JSON.parse((await post('/api/chat/messages', { text: 'hi' })).body)).toEqual({ sent: true });
    expect(JSON.parse((await post('/api/chat/answers', { item: 1, value: 'yes' })).body)).toEqual({
      answered: true,
    });
    expect(JSON.parse((await post('/api/chat/cancel', {})).body)).toEqual({ cancelled: true });
    expect(JSON.parse((await post('/api/chat/end', {})).body)).toEqual({ chat: null });
  });

  it('refuses posts from another origin', async () => {
    expect((await post('/api/task/stop', {}, { origin: 'http://evil.example' })).status).toBe(403);
  });
});
