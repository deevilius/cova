import http from 'node:http';
import type { AddressInfo } from 'node:net';

import { OCTANE_TEST_FIELDS } from '@comdirect-qa/cova-integrations';

import {
  builds,
  JENKINS_JOB,
  type PracticeBuild,
  PRACTICE_AUTHOR,
  PRACTICE_PROJECT,
  PRACTICE_USER,
  type PracticePage,
  type PracticeTicket,
  pages,
  SHARED_SPACE,
  TEST_LEAD_FIELD,
  tickets,
  versions,
  WORKSPACE,
} from './data.js';

/**
 * Jira, Confluence, ALM Octane and Jenkins as far as COVA talks to them, on one port of 127.0.0.1 with invented data.
 * The clients of `cova-integrations` and `cova-confluence` run against it unchanged; what the tester does (comments,
 * published tests) stays in memory until Studio stops. Every service wants its token, as in real life.
 */

/** The token and secret of every simulated service. */
export const PRACTICE_TOKEN = 'practice-token';
export const PRACTICE_CLIENT_ID = 'practice_client';
const SESSION = 'practice-session';
const EPIC_FIELD = 'customfield_10001';
const MAX_BODY = 5 * 1024 * 1024;

interface Comment {
  id: string;
  author: string;
  created: string;
  body: string;
}

/** A test in the simulated Octane. */
export interface OctaneRecord {
  id: string;
  subtype: 'test_manual' | 'test_automated';
  name: string;
  description?: string;
  script?: string;
  last_modified: string;
  /** Automated tests: how Octane matches results. */
  component?: string;
  package?: string;
  class_name?: string;
}

export interface PracticeServices {
  /** `http://127.0.0.1:<port>` – the services are below `/jira`, `/confluence`, `/octane` and `/jenkins`. */
  url: string;
  /** Puts a test into Octane, for cases that are published from the start. */
  addOctaneTest(test: Omit<OctaneRecord, 'last_modified'>): void;
  octaneTests(): OctaneRecord[];
  jiraComments(key: string): Comment[];
  pageComments(id: string): Comment[];
  /** Posts a comment of the tester, as the recorded agent does after an OK. The author answers at once. */
  commentOnPage(id: string, body: string): Comment;
  commentOnTicket(key: string, body: string): Comment;
  close(): Promise<void>;
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface Request {
  method: string;
  /** The path below the service, e.g. `/rest/api/2/myself`. */
  path: string;
  query: URLSearchParams;
  headers: http.IncomingHttpHeaders;
  body: string;
}

/** A JSON answer, or a page for the browser. */
type Answer = { json: unknown; status?: number; cookie?: string } | { html: string };

const bearer = (request: Request) => {
  if (request.headers.authorization !== `Bearer ${PRACTICE_TOKEN}`) {
    throw new Refusal(401, 'Unauthorized');
  }
};

const json = (text: string): Record<string, unknown> => {
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    throw new Refusal(400, 'Not valid JSON');
  }
};

const escapeHtml = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const plain = (html: string) =>
  html
    .replace(/<\/(p|li|h\d|div)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .trim();

/** A page of a simulated service, for the links that Studio opens in the browser. */
function view(service: string, title: string, parts: Array<[heading: string, text: string]>): Answer {
  const sections = parts
    .filter(([, text]) => text)
    .map(([heading, text]) => `<h2>${escapeHtml(heading)}</h2><pre>${escapeHtml(text)}</pre>`)
    .join('');
  return {
    html: `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:46rem;margin:0 auto;padding:1.5rem;color:#1b1b1b;background:#fff}
.note{background:#fff3c4;padding:.5rem .75rem;border-radius:.375rem}pre{white-space:pre-wrap;font:inherit}</style></head>
<body><p class="note"><strong>Practice data.</strong> This is not the real ${escapeHtml(service)}: COVA Studio simulates it.</p>
<h1>${escapeHtml(title)}</h1>${sections}</body></html>`,
  };
}

const commentText = (comments: Comment[]) =>
  comments.map((comment) => `${comment.author}:\n${plain(comment.body)}`).join('\n\n');

/** What a JQL query of COVA asks for: project, fix version and "not done". The rest of JQL is not simulated. */
export function matchingTickets(jql: string, all: PracticeTicket[] = tickets): PracticeTicket[] {
  const value = (field: string) => new RegExp(`\\b${field} = "([^"]*)"`, 'i').exec(jql)?.[1];
  const project = value('project');
  const fixVersion = value('fixVersion');
  const open = /statusCategory != Done/i.test(jql);
  return all.filter(
    (ticket) =>
      ticket.type !== 'Epic' &&
      (project === undefined || ticket.key.startsWith(`${project}-`)) &&
      (fixVersion === undefined || ticket.fixVersion === fixVersion) &&
      (!open || ticket.category !== 'done'),
  );
}

export async function startPracticeServices(now: () => number = Date.now): Promise<PracticeServices> {
  const octane = new Map<string, OctaneRecord>();
  const ticketComments = new Map<string, Comment[]>();
  const pageComments = new Map<string, Comment[]>();
  const nightly = builds(now());
  let nextId = 90_001;
  let url = '';

  const comment = (store: Map<string, Comment[]>, key: string, author: string, body: string) => {
    const entry = { id: String(nextId++), author, created: new Date(now()).toISOString(), body };
    store.set(key, [...(store.get(key) ?? []), entry]);
    return entry;
  };
  const ticketOf = (key: string): PracticeTicket => {
    const ticket = tickets.find((candidate) => candidate.key === key);
    if (!ticket) {
      throw new Refusal(404, `Issue ${key} does not exist. The practice tickets: SHOP-101 to SHOP-106.`);
    }
    return ticket;
  };
  const pageOf = (id: string | null | undefined): PracticePage => {
    const page = pages.find((candidate) => candidate.id === id);
    if (!page) {
      throw new Refusal(404, `Page ${id ?? ''} does not exist.`);
    }
    return page;
  };
  const commentOnPage = (id: string, body: string) => {
    const page = pageOf(id);
    const posted = comment(pageComments, page.id, PRACTICE_USER, body);
    comment(
      pageComments,
      page.id,
      PRACTICE_AUTHOR,
      '<p>Thank you, good questions. I have answered them and completed the page.</p>',
    );
    return posted;
  };
  const commentOnTicket = (key: string, body: string) =>
    comment(ticketComments, ticketOf(key).key, PRACTICE_USER, body);

  // -------------------------------------------------------------------------------------------------------------
  // Jira Server, REST API v2

  const issue = (ticket: PracticeTicket) => ({
    id: ticket.id,
    key: ticket.key,
    fields: {
      summary: ticket.summary,
      description: ticket.description,
      issuetype: { name: ticket.type },
      status: { name: ticket.status, statusCategory: { key: ticket.category } },
      components: ticket.components.map((name) => ({ name })),
      labels: ticket.labels,
      fixVersions: ticket.fixVersion ? [{ name: ticket.fixVersion }] : [],
      issuelinks: [],
      ...(ticket.epic ? { [EPIC_FIELD]: ticket.epic } : {}),
    },
  });
  const jiraComment = (entry: Comment) => ({
    id: entry.id,
    author: { displayName: entry.author },
    created: entry.created,
    body: entry.body,
  });

  const jira = (request: Request): Answer => {
    const browse = /^\/browse\/([^/]+)$/.exec(request.path);
    if (browse) {
      const ticket = ticketOf(decodeURIComponent(browse[1]!));
      return view('Jira', `${ticket.key} ${ticket.summary}`, [
        ['Status', `${ticket.type} · ${ticket.status}`],
        ['Description', ticket.description],
        ['Comments', commentText(ticketComments.get(ticket.key) ?? [])],
      ]);
    }
    bearer(request);
    const { method, path } = request;
    if (path === '/rest/api/2/myself') {
      return { json: { displayName: PRACTICE_USER, name: 'pat' } };
    }
    if (path === '/rest/api/2/field') {
      return {
        json: [
          { id: 'summary', name: 'Summary' },
          {
            id: EPIC_FIELD,
            name: 'Epic Link',
            schema: { custom: 'com.pyxis.greenhopper.jira:gh-epic-link' },
          },
          { id: 'customfield_10002', name: TEST_LEAD_FIELD },
        ],
      };
    }
    if (path === `/rest/api/2/project/${PRACTICE_PROJECT}/versions`) {
      return { json: versions };
    }
    if (path === '/rest/api/2/search' && method === 'POST') {
      const body = json(request.body);
      const found = matchingTickets(String(body.jql ?? ''));
      const startAt = Number(body.startAt ?? 0);
      const maxResults = Number(body.maxResults ?? 50);
      return {
        json: {
          startAt,
          maxResults,
          total: found.length,
          issues: found.slice(startAt, startAt + maxResults).map(issue),
        },
      };
    }
    const single = /^\/rest\/api\/2\/issue\/([^/]+)(?:\/(comment|remotelink))?$/.exec(path);
    if (single) {
      const ticket = ticketOf(decodeURIComponent(single[1]!));
      if (single[2] === 'remotelink') {
        return {
          json: (ticket.pages ?? []).map((id) => ({
            application: { type: 'com.atlassian.confluence', name: 'Confluence' },
            object: {
              url: `${url}/confluence/pages/viewpage.action?pageId=${id}`,
              title: pageOf(id).title,
            },
          })),
        };
      }
      if (single[2] === 'comment') {
        if (method === 'POST') {
          return {
            json: jiraComment(commentOnTicket(ticket.key, String(json(request.body).body ?? ''))),
            status: 201,
          };
        }
        return { json: { comments: (ticketComments.get(ticket.key) ?? []).map(jiraComment) } };
      }
      return { json: issue(ticket) };
    }
    throw new Refusal(404, `The practice Jira does not know ${method} ${path}.`);
  };

  // -------------------------------------------------------------------------------------------------------------
  // Confluence Server, REST API v1

  const content = (page: PracticePage) => ({
    id: page.id,
    type: 'page',
    title: page.title,
    space: { key: PRACTICE_PROJECT },
    version: { number: 1 + (pageComments.get(page.id)?.length ? 1 : 0) },
    body: { storage: { value: page.storage } },
  });

  const confluence = (request: Request): Answer => {
    const { method, path, query } = request;
    if (path === '/pages/viewpage.action') {
      const page = pageOf(query.get('pageId'));
      return view('Confluence', page.title, [
        ['Page', plain(page.storage)],
        ['Comments', commentText(pageComments.get(page.id) ?? [])],
      ]);
    }
    bearer(request);
    if (path === '/rest/api/user/current') {
      return { json: { displayName: PRACTICE_USER, username: 'pat' } };
    }
    if (path === '/rest/api/content' && method === 'GET') {
      const found = pages.filter((page) => page.title === query.get('title'));
      return { json: { results: found.map(content) } };
    }
    if (path === '/rest/api/content' && method === 'POST') {
      const body = json(request.body) as {
        container?: { id?: string };
        body?: { storage?: { value?: string } };
      };
      const posted = commentOnPage(String(body.container?.id), body.body?.storage?.value ?? '');
      return { json: { id: posted.id, type: 'comment', title: '' } };
    }
    const comments = /^\/rest\/api\/content\/([^/]+)\/child\/comment$/.exec(path);
    if (comments) {
      return {
        json: {
          results: (pageComments.get(pageOf(comments[1]).id) ?? []).map((entry) => ({
            id: entry.id,
            type: 'comment',
            title: '',
            body: { storage: { value: entry.body } },
            history: { createdBy: { displayName: entry.author }, createdDate: entry.created },
            ancestors: [],
          })),
        },
      };
    }
    const single = /^\/rest\/api\/content\/([^/]+)$/.exec(path);
    if (single) {
      return { json: content(pageOf(single[1])) };
    }
    throw new Refusal(404, `The practice Confluence does not know ${method} ${path}.`);
  };

  // -------------------------------------------------------------------------------------------------------------
  // ALM Octane

  const workspacePath = `/api/shared_spaces/${SHARED_SPACE}/workspaces/${WORKSPACE}`;
  const octaneTest = (id: string) => {
    const test = octane.get(id);
    if (!test) {
      throw new Refusal(404, `Entity ${id} does not exist.`);
    }
    return test;
  };
  const touch = (test: OctaneRecord, fields: Record<string, unknown>) =>
    Object.assign(test, fields, { id: test.id, last_modified: new Date(now()).toISOString() });

  const octaneApi = (request: Request): Answer => {
    const { method, path } = request;
    if (path === '/ui/' || path === '/ui') {
      // the id is behind the #, which the browser does not send: list all tests
      return view(
        'ALM Octane',
        'Tests in Octane',
        [...octane.values()].map((test) => [
          `${test.id} ${test.name}`,
          [plain(test.description ?? ''), test.script ?? ''].filter(Boolean).join('\n\n'),
        ]),
      );
    }
    if (path === '/authentication/sign_in') {
      const body = json(request.body);
      if (body.client_id !== PRACTICE_CLIENT_ID || body.client_secret !== PRACTICE_TOKEN) {
        throw new Refusal(401, 'Unauthorized');
      }
      return { json: {}, cookie: `LWSSO_COOKIE_KEY=${SESSION}; Path=/; HttpOnly; SameSite=Strict` };
    }
    if (path === '/authentication/sign_out') {
      return { json: {} };
    }
    if (!(request.headers.cookie ?? '').includes(`LWSSO_COOKIE_KEY=${SESSION}`)) {
      throw new Refusal(401, 'Unauthorized');
    }
    if (path === workspacePath) {
      return { json: { type: 'workspace', id: WORKSPACE, name: 'Practice workspace' } };
    }
    if (path.startsWith(`${workspacePath}/`)) {
      const rest = path.slice(workspacePath.length);
      const script = /^\/tests\/(\d+)\/script$/.exec(rest);
      if (script) {
        const test = octaneTest(script[1]!);
        if (method === 'PUT') {
          touch(test, { script: String(json(request.body).script ?? '') });
        }
        return { json: { script: test.script ?? '' } };
      }
      const created = /^\/(manual|automated)_tests$/.exec(rest);
      if (created && method === 'POST') {
        const [entity] = (json(request.body).data ?? []) as Array<Record<string, unknown>>;
        const test = {
          ...entity,
          id: String(nextId++),
          name: String(entity?.name ?? ''),
          subtype: created[1] === 'manual' ? ('test_manual' as const) : ('test_automated' as const),
          last_modified: new Date(now()).toISOString(),
        };
        octane.set(test.id, test);
        return { json: { total_count: 1, data: [{ type: 'test', id: test.id }] }, status: 201 };
      }
      const single = /^\/(?:manual_|automated_)?tests\/(\d+)$/.exec(rest);
      if (single) {
        const test = octaneTest(single[1]!);
        if (method === 'PUT') {
          touch(test, json(request.body));
        }
        return { json: { ...test, script: undefined } };
      }
      if (rest === '/metadata/fields') {
        const kind = /test_automated/.test(request.query.get('query') ?? '') ? 'automated' : 'manual';
        return {
          json: {
            data: OCTANE_TEST_FIELDS[kind].map((name) => ({
              name,
              label: name,
              required: name === 'name',
              editable: true,
            })),
          },
        };
      }
      if (rest === '/runs' || rest === '/defects') {
        return { json: { total_count: 0, data: [] } };
      }
    }
    throw new Refusal(404, `The practice Octane does not know ${method} ${path}.`);
  };

  // -------------------------------------------------------------------------------------------------------------
  // Jenkins

  const jobPath = JENKINS_JOB.split('/')
    .map((segment) => `/job/${segment}`)
    .join('');
  const buildJson = (build: PracticeBuild) => ({
    number: build.number,
    result: build.result,
    building: false,
    timestamp: build.timestamp,
    duration: build.duration,
    url: `${url}/jenkins${jobPath}/${build.number}/`,
    displayName: `#${build.number}`,
    artifacts: [],
  });

  const jenkins = (request: Request): Answer => {
    const { path } = request;
    const page = new RegExp(`^${jobPath}(?:/(\\d+))?/?$`).exec(path);
    if (page) {
      const build = nightly.find(({ number }) => String(number) === page[1]);
      return view('Jenkins', `${JENKINS_JOB}${build ? ` #${build.number}` : ''}`, [
        [
          'Builds',
          (build ? [build] : nightly).map(({ number, result }) => `#${number} ${result}`).join('\n'),
        ],
      ]);
    }
    const basic = `Basic ${Buffer.from(`pat:${PRACTICE_TOKEN}`).toString('base64')}`;
    if (request.headers.authorization !== basic) {
      throw new Refusal(401, 'Unauthorized');
    }
    if (path === '/me/api/json') {
      return { json: { fullName: PRACTICE_USER, id: 'pat' } };
    }
    if (path === `${jobPath}/api/json`) {
      return { json: { builds: nightly.map(buildJson) } };
    }
    const single = new RegExp(`^${jobPath}/(\\d+)(/testReport)?/api/json$`).exec(path);
    const build = single && nightly.find(({ number }) => String(number) === single[1]);
    if (build && !single[2]) {
      return { json: buildJson(build) };
    }
    if (build?.counts) {
      return { json: build.counts };
    }
    throw new Refusal(404, `The practice Jenkins does not know ${path}.`);
  };

  // -------------------------------------------------------------------------------------------------------------

  const services: Record<string, (request: Request) => Answer> = {
    jira,
    confluence,
    octane: octaneApi,
    jenkins,
  };

  const server = http.createServer((incoming, response) => {
    void (async () => {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of incoming) {
        size += (chunk as Buffer).length;
        if (size > MAX_BODY) {
          throw new Refusal(413, 'Too large');
        }
        chunks.push(chunk as Buffer);
      }
      const target = new URL(incoming.url ?? '/', url);
      const [, name = '', rest = '/'] = /^\/([^/]+)(\/.*)?$/.exec(target.pathname) ?? [];
      if (!Object.hasOwn(services, name)) {
        throw new Refusal(404, 'Not found');
      }
      return services[name]!({
        method: incoming.method ?? 'GET',
        path: rest,
        query: target.searchParams,
        headers: incoming.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      });
    })().then(
      (answer) => {
        if ('html' in answer) {
          response.writeHead(200, {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
          });
          response.end(answer.html);
          return;
        }
        response.writeHead(answer.status ?? 200, {
          'Content-Type': 'application/json',
          ...(answer.cookie ? { 'Set-Cookie': answer.cookie } : {}),
        });
        response.end(JSON.stringify(answer.json));
      },
      (error: Error) => {
        response.writeHead(error instanceof Refusal ? error.status : 500, {
          'Content-Type': 'application/json',
        });
        response.end(JSON.stringify({ errorMessages: [error.message] }));
      },
    );
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  return {
    url,
    addOctaneTest: (test) =>
      void octane.set(test.id, { ...test, last_modified: new Date(now()).toISOString() }),
    octaneTests: () => [...octane.values()],
    jiraComments: (key) => ticketComments.get(key) ?? [],
    pageComments: (id) => pageComments.get(id) ?? [],
    commentOnPage,
    commentOnTicket,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}
