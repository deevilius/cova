import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { findStudio } from '../src/commands/app.js';
import type { StudioServices } from '../src/server/api.js';
import { EventHub, formatEvent } from '../src/server/events.js';
import {
  allowedHosts,
  checkRequest,
  readCookie,
  sameToken,
  SESSION_COOKIE,
  sessionCookie,
} from '../src/server/security.js';
import { resolveAppFile, startStudioServer, type StudioServer } from '../src/server/server.js';

const server = { port: 4310, token: 'secret-token' };
const host = '127.0.0.1:4310';
const cookie = `${SESSION_COOKIE}=secret-token`;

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
      checkRequest({ method: 'GET', url: '/api/session', host, cookie: `${SESSION_COOKIE}=wrong` }, server),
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
    expect(readCookie('a=1; cova_session=abc=; b=2', SESSION_COOKIE)).toBe('abc=');
    expect(readCookie(undefined, SESSION_COOKIE)).toBeUndefined();
    expect(sameToken('abc', 'abc')).toBe(true);
    expect(sameToken('abd', 'abc')).toBe(false);
    expect(sameToken('ab', 'abc')).toBe(false);
    expect(sameToken(undefined, 'abc')).toBe(false);
    expect(sessionCookie('t')).toBe('cova_session=t; HttpOnly; SameSite=Strict; Path=/');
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
    req.end();
  });
}

const services: StudioServices = {
  session: async () => ({
    version: '9.9.9',
    workspace: 'cova',
    projects: [{ name: 'saucedemo' }],
    last: {},
  }),
  stages: async (name) => (name === 'saucedemo' ? [] : undefined),
  results: async () => [],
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

    const session = await request(studio, '/api/session', { cookie: 'cova_session=tok' });
    expect(session.status).toBe(200);
    expect(JSON.parse(session.body)).toMatchObject({ version: '9.9.9' });
    expect(session.headers['content-security-policy']).toContain("default-src 'self'");

    expect(
      (await request(studio, '/api/projects/saucedemo/stages', { cookie: 'cova_session=tok' })).status,
    ).toBe(200);
    expect((await request(studio, '/api/projects/nope/stages', { cookie: 'cova_session=tok' })).status).toBe(
      404,
    );
    expect(JSON.parse((await request(studio, '/api/results', { cookie: 'cova_session=tok' })).body)).toEqual(
      [],
    );
    expect((await request(studio, '/api/unknown', { cookie: 'cova_session=tok' })).status).toBe(404);
    expect((await request(studio, '/api/session', { cookie: 'cova_session=tok' }, 'DELETE')).status).toBe(
      405,
    );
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
    const stream = await request(studio, '/api/events', { cookie: 'cova_session=tok' });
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
      const answer = await request(failing, '/api/results', { cookie: 'cova_session=tok' });
      expect(answer.status).toBe(500);
      expect(JSON.parse(answer.body)).toEqual({ error: 'boom' });
    } finally {
      await failing.close();
    }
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
    const { workspaceServices } = await import('../src/server/api.js');
    const { findWorkspace } = await import('../src/workspace.js');
    const workspace = findWorkspace(import.meta.dirname)!;
    const live = workspaceServices(workspace, '1.2.3');

    const session = await live.session();
    expect(session.version).toBe('1.2.3');
    expect(session.projects.map((project) => project.name)).toContain('saucedemo');

    const stages = await live.stages('saucedemo');
    expect(stages?.map((stage) => stage.name)).toContain('local');
    expect(JSON.stringify(stages)).not.toMatch(/password/i);
    expect(await live.stages('no-such-project')).toBeUndefined();

    const results = await live.results();
    expect(Array.isArray(results)).toBe(true);
    for (const run of results) {
      expect(typeof run.project).toBe('string');
    }
  });
});
