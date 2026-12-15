import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  checkInvocation,
  copilotPrompt,
  extractComment,
  type CheckContext,
  runCheck,
} from '../src/commands/check.js';
import { commentsToMarkdown, confirmAndPost } from '../src/commands/confluence.js';
import {
  CloudClient,
  type Comment,
  type ConfluenceClient,
  confluenceSettings,
  isCovaComment,
  markdownToStorage,
  type Page,
  parsePageRef,
  ServerClient,
  storageToMarkdown,
} from '../src/confluence/index.js';
import { CliError } from '../src/output.js';

describe('parsePageRef', () => {
  it('reads page ids and the URL forms of Server and Cloud', () => {
    expect(parsePageRef('123456')).toEqual({ id: '123456' });
    expect(parsePageRef('https://confluence.example.com/pages/viewpage.action?pageId=42')).toEqual({
      id: '42',
    });
    expect(parsePageRef('https://acme.atlassian.net/wiki/spaces/QA/pages/987/Order+Entry')).toEqual({
      id: '987',
    });
    expect(parsePageRef('https://confluence.example.com/display/QA/Order+%C3%9Cbersicht')).toEqual({
      spaceKey: 'QA',
      title: 'Order Übersicht',
    });
  });

  it('explains short links and rejects anything else', () => {
    expect(() => parsePageRef('https://confluence.example.com/x/AbC1')).toThrow(/page id/);
    expect(() => parsePageRef('order entry')).toThrow(CliError);
  });
});

describe('confluenceSettings', () => {
  it('detects Cloud by the host and Server otherwise', () => {
    expect(
      confluenceSettings({
        CONFLUENCE_URL: 'https://acme.atlassian.net/wiki/',
        CONFLUENCE_TOKEN: 't',
        CONFLUENCE_EMAIL: 'a@b.c',
      }),
    ).toEqual({ flavor: 'cloud', baseUrl: 'https://acme.atlassian.net', token: 't', email: 'a@b.c' });
    expect(
      confluenceSettings({ CONFLUENCE_URL: 'https://wiki.example.com/confluence/', CONFLUENCE_TOKEN: 't' }),
    ).toEqual({
      flavor: 'server',
      baseUrl: 'https://wiki.example.com/confluence',
      token: 't',
      email: undefined,
    });
  });

  it('names what is missing without showing the token', () => {
    expect(() => confluenceSettings({})).toThrow(/CONFLUENCE_URL is not set/);
    expect(() =>
      confluenceSettings({ CONFLUENCE_URL: 'https://x.atlassian.net', CONFLUENCE_TOKEN: 's3cret' }),
    ).toThrow(/CONFLUENCE_EMAIL/);
    expect(() =>
      confluenceSettings({
        CONFLUENCE_URL: 'https://x',
        CONFLUENCE_TOKEN: 's3cret',
        CONFLUENCE_FLAVOR: 'dc',
      }),
    ).toThrow(/server" or "cloud/);
  });
});

/** A fetch that answers from a table of `METHOD url` → JSON and records the requests. */
function fakeFetch(responses: Record<string, unknown>) {
  const calls: { method: string; url: string; headers: Record<string, string>; body?: unknown }[] = [];
  const impl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({
      method,
      url: String(url),
      headers: init?.headers as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    });
    const key = `${method} ${String(url)}`;
    if (!(key in responses)) {
      return new Response(JSON.stringify({ message: 'No content found' }), { status: 404 });
    }
    const value = responses[key];
    return value instanceof Response ? value : new Response(JSON.stringify(value), { status: 200 });
  });
  return { impl: impl as unknown as typeof fetch, calls };
}

describe('ServerClient', () => {
  const settings = { flavor: 'server' as const, baseUrl: 'https://wiki.example.com', token: 'pat' };

  it('reads a page and its comments with a bearer token', async () => {
    const { impl, calls } = fakeFetch({
      'GET https://wiki.example.com/rest/api/content/42?expand=body.storage,version,space': {
        id: '42',
        title: 'Order entry',
        space: { key: 'QA' },
        version: { number: 7 },
        body: { storage: { value: '<p>Hallo</p>' } },
      },
      'GET https://wiki.example.com/rest/api/content/42/child/comment?expand=body.storage,history,ancestors&depth=all&limit=100':
        {
          results: [
            {
              id: '2',
              type: 'comment',
              title: '',
              body: { storage: { value: '<p>Antwort</p>' } },
              history: { createdBy: { displayName: 'Autor' }, createdDate: '2026-12-02T10:00:00Z' },
              ancestors: [
                { id: '42', type: 'page' },
                { id: '1', type: 'comment' },
              ],
            },
            {
              id: '1',
              type: 'comment',
              title: '',
              body: { storage: { value: '<h2>COVA Anforderungsprüfung</h2><p>…</p>' } },
              history: { createdBy: { displayName: 'Tester' }, createdDate: '2026-12-01T10:00:00Z' },
              ancestors: [{ id: '42', type: 'page' }],
            },
          ],
        },
    });
    const client = new ServerClient(settings, impl);

    const page = await client.getPage({ id: '42' });
    expect(page).toMatchObject({ id: '42', title: 'Order entry', spaceKey: 'QA', version: 7 });
    expect(page.url).toBe('https://wiki.example.com/pages/viewpage.action?pageId=42');
    expect(calls[0]!.headers.Authorization).toBe('Bearer pat');

    const comments = await client.listComments('42');
    expect(comments.map((c) => [c.id, c.parentId, c.author, c.isCova])).toEqual([
      ['1', undefined, 'Tester', true],
      ['2', '1', 'Autor', false],
    ]);
  });

  it('finds /display/ pages by space and title and posts page comments', async () => {
    const { impl, calls } = fakeFetch({
      'GET https://wiki.example.com/rest/api/content?spaceKey=QA&title=Order+entry&expand=body.storage%2Cversion%2Cspace':
        { results: [{ id: '42', title: 'Order entry', version: { number: 1 } }] },
      'POST https://wiki.example.com/rest/api/content': { id: '99' },
    });
    const client = new ServerClient(settings, impl);
    expect((await client.getPage({ spaceKey: 'QA', title: 'Order entry' })).id).toBe('42');

    const posted = await client.addComment('42', '<p>x</p>');
    expect(calls[1]!.body).toEqual({
      type: 'comment',
      container: { id: '42', type: 'page' },
      body: { storage: { value: '<p>x</p>', representation: 'storage' } },
    });
    expect(posted.url).toContain('focusedCommentId=99');
  });

  it('turns HTTP errors into hints', async () => {
    const { impl } = fakeFetch({
      'GET https://wiki.example.com/rest/api/content/1?expand=body.storage,version,space': new Response('', {
        status: 401,
      }),
    });
    const client = new ServerClient(settings, impl);
    await expect(client.getPage({ id: '1' })).rejects.toThrow(/401.*personal access token/);
    await expect(client.getPage({ id: '2' })).rejects.toThrow(/404/);
  });
});

describe('CloudClient', () => {
  const settings = {
    flavor: 'cloud' as const,
    baseUrl: 'https://acme.atlassian.net',
    token: 'tok',
    email: 'me@acme.io',
  };

  it('uses API v2 with basic auth, resolves replies and author names, posts footer comments', async () => {
    const wiki = 'https://acme.atlassian.net/wiki';
    const { impl, calls } = fakeFetch({
      [`GET ${wiki}/api/v2/pages/7?body-format=storage`]: {
        id: '7',
        title: 'Login',
        spaceId: '5',
        version: { number: 3 },
        body: { storage: { value: '<p>x</p>' } },
        _links: { webui: '/spaces/QA/pages/7/Login' },
      },
      [`GET ${wiki}/api/v2/spaces/5`]: { key: 'QA' },
      [`GET ${wiki}/api/v2/pages/7/footer-comments?body-format=storage&limit=100`]: {
        results: [
          {
            id: '10',
            version: { authorId: 'acc1', createdAt: '2026-12-01' },
            body: { storage: { value: '<p>Frage</p>' } },
          },
        ],
      },
      [`GET ${wiki}/api/v2/footer-comments/10/children?body-format=storage&limit=100`]: {
        results: [
          {
            id: '11',
            version: { authorId: 'acc1', createdAt: '2026-12-02' },
            body: { storage: { value: '<p>Antwort</p>' } },
          },
        ],
      },
      [`GET ${wiki}/api/v2/footer-comments/11/children?body-format=storage&limit=100`]: { results: [] },
      [`GET ${wiki}/rest/api/user?accountId=acc1`]: { displayName: 'Erika' },
      [`POST ${wiki}/api/v2/footer-comments`]: {
        id: '12',
        _links: { webui: '/spaces/QA/pages/7?focusedCommentId=12' },
      },
    });
    const client = new CloudClient(settings, impl);

    const page = await client.getPage({ id: '7' });
    expect(page).toMatchObject({
      id: '7',
      spaceKey: 'QA',
      version: 3,
      url: `${wiki}/spaces/QA/pages/7/Login`,
    });
    expect(calls[0]!.headers.Authorization).toBe(`Basic ${Buffer.from('me@acme.io:tok').toString('base64')}`);

    const comments = await client.listComments('7');
    expect(comments.map((c) => [c.id, c.parentId, c.author])).toEqual([
      ['10', undefined, 'Erika'],
      ['11', '10', 'Erika'],
    ]);

    const posted = await client.addComment('7', '<p>y</p>');
    expect(calls.at(-1)!.body).toEqual({
      pageId: '7',
      body: { representation: 'storage', value: '<p>y</p>' },
    });
    expect(posted.url).toBe(`${wiki}/spaces/QA/pages/7?focusedCommentId=12`);
  });
});

describe('storage format', () => {
  it('turns a requirement page into readable Markdown', () => {
    const storage =
      '<h1>Order</h1><p>Die Order wird <strong>zeitnah</strong> bestätigt&nbsp;&amp; gespeichert.</p>' +
      '<ul><li>AK 1<ul><li>Detail</li></ul></li><li>AK 2</li></ul>' +
      '<table><tbody><tr><th>Feld</th><th>Regel</th></tr><tr><td>Menge</td><td><p>1 | 999</p></td></tr></tbody></table>' +
      '<ac:structured-macro ac:name="info"><ac:parameter ac:name="title">Hinweis</ac:parameter>' +
      '<ac:rich-text-body><p>tbd</p></ac:rich-text-body></ac:structured-macro>' +
      '<p>Siehe <ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">QA-1</ac:parameter></ac:structured-macro> und ' +
      '<ac:link><ri:page ri:content-title="Glossar" /></ac:link>.</p>' +
      '<ac:structured-macro ac:name="toc" />';
    expect(storageToMarkdown(storage)).toBe(
      [
        '# Order',
        '',
        'Die Order wird **zeitnah** bestätigt & gespeichert.',
        '',
        '- AK 1',
        '  - Detail',
        '- AK 2',
        '',
        '| Feld | Regel |',
        '| --- | --- |',
        '| Menge | 1 \\| 999 |',
        '',
        '> **INFO: Hinweis**',
        '> tbd',
        '',
        'Siehe [Jira: QA-1] und [Seite: Glossar].',
        '',
      ].join('\n'),
    );
  });

  it('turns the review comment into storage format', () => {
    const markdown = [
      '## COVA Anforderungsprüfung',
      '',
      'Geprüft von Erika · 2026-12-14',
      '',
      '| Kriterium | Status |',
      '| --- | --- |',
      '| E1 <vage> | ⚠️ |',
      '',
      '### Rückfragen',
      '',
      '1. **E1** – „zeitnah“ – Wie schnell?',
      '2. `T2` [Jira](https://jira.example.com/browse/QA-1)',
    ].join('\n');
    expect(markdownToStorage(markdown)).toBe(
      '<h2>COVA Anforderungsprüfung</h2><p>Geprüft von Erika · 2026-12-14</p>' +
        '<table><tbody><tr><th>Kriterium</th><th>Status</th></tr><tr><td>E1 &lt;vage&gt;</td><td>⚠️</td></tr></tbody></table>' +
        '<h3>Rückfragen</h3><ol><li><strong>E1</strong> – „zeitnah“ – Wie schnell?</li>' +
        '<li><code>T2</code> <a href="https://jira.example.com/browse/QA-1">Jira</a></li></ol>',
    );
    expect(isCovaComment(markdownToStorage(markdown))).toBe(true);
    expect(isCovaComment('<p>Danke!</p>')).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------

const page: Page = {
  id: '42',
  title: 'Order entry',
  spaceKey: 'QA',
  version: 7,
  url: 'https://wiki/42',
  storage: '<p>Die Order wird zeitnah bestätigt.</p>',
};
const covaComment: Comment = {
  id: '1',
  author: 'Tester',
  created: '2026-12-01T10:00',
  storage: '<h2>COVA Anforderungsprüfung</h2><p>1. Wie schnell?</p>',
  isCova: true,
};
const reply: Comment = {
  id: '2',
  parentId: '1',
  author: 'Autor',
  created: '2026-12-02T10:00',
  storage: '<p>2 Sekunden</p>',
  isCova: false,
};

function fakeClient(comments: Comment[] = []): ConfluenceClient & { posted: string[] } {
  const posted: string[] = [];
  return {
    flavor: 'server',
    posted,
    getPage: vi.fn(async () => page),
    listComments: vi.fn(async () => comments),
    addComment: vi.fn(async (_id: string, storage: string) => {
      posted.push(storage);
      return { id: '99', url: 'https://wiki/42#comment-99' };
    }),
    currentUser: vi.fn(async () => 'Erika'),
  };
}

describe('commentsToMarkdown', () => {
  it('nests replies under their comment and marks COVA comments', () => {
    const markdown = commentsToMarkdown([covaComment, reply]);
    expect(markdown).toContain('### Kommentar von Tester, 2026-12-01 (COVA)');
    expect(markdown).toContain('#### Antwort von Autor, 2026-12-02\n\n2 Sekunden');
    expect(commentsToMarkdown([])).toContain('Keine Kommentare');
  });
});

describe('cova check', () => {
  let root: string;
  const copilot = { command: 'copilot', args: [] };
  const draft = '## COVA Anforderungsprüfung\n\n### Rückfragen\n\nKeine Rückfragen.\n';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-check-'));
    fs.mkdirSync(path.join(root, 'requirements'));
    fs.writeFileSync(path.join(root, 'requirements', 'catalog.md'), '- **E1 Keine vagen Begriffe**\n');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('runs Copilot once without chat, shell or file changes – with page, comments and catalog in the prompt', async () => {
    const client = fakeClient([covaComment, reply]);
    const run = vi.fn(async (_copilot: unknown, _args: string[], _cwd: string) => `Here you go:\n\n${draft}`);

    await runCheck('42', { root, client, copilot, run, interactive: false });

    expect(run).toHaveBeenCalledTimes(1);
    const args = run.mock.calls[0]![1];
    expect(args).toEqual(
      expect.arrayContaining([
        '-p',
        '--agent=cova-analyst',
        '-s',
        '--no-ask-user',
        '--deny-tool=shell',
        '--deny-tool=write',
      ]),
    );
    const prompt = args[args.indexOf('-p') + 1]!;
    expect(prompt).toContain('E1 Keine vagen Begriffe');
    expect(prompt).toContain('Die Order wird zeitnah bestätigt.');
    expect(prompt).toContain('2 Sekunden');
    expect(prompt).toContain('1 earlier COVA review comment');
    expect(prompt).toContain('Geprüft von Erika');
    // the draft without Copilot's chatter, nothing posted without confirmation
    expect(fs.readFileSync(path.join(root, 'target', 'requirements-review', '42.md'), 'utf8')).toBe(draft);
    expect(client.posted).toEqual([]);
  });

  it('posts the draft after the tester chose to', async () => {
    const client = fakeClient();
    await runCheck('42', { root, client, copilot, run: async () => draft, yes: true, interactive: false });
    expect(client.posted).toHaveLength(1);
    expect(client.posted[0]).toContain('<h2>COVA Anforderungsprüfung</h2>');
  });

  it('prints a prompt for Copilot Chat with --print and needs no Copilot CLI', async () => {
    const client = fakeClient();
    const output: string[] = [];
    vi.mocked(console.log).mockImplementation((text: string) => void output.push(text));
    await runCheck('42', { root, client, print: true, copilot: undefined, interactive: false });
    expect(output.join('\n')).toContain('Act as the COVA agent cova-analyst');
    expect(output.join('\n')).toContain(
      'npx cova confluence comment 42 --file target/requirements-review/42.md',
    );
  });

  it('moves long material into a file the agent reads, because of the command line limit', () => {
    const context: CheckContext = {
      page,
      comments: [],
      catalog: 'x'.repeat(100),
      reviewer: 'Erika',
      date: '2026-12-14',
    };
    expect(copilotPrompt(context, root, 100_000).contextFile).toBeUndefined();
    const long = copilotPrompt(context, root, 50);
    expect(long.prompt).toContain('target/requirements-review/42.context.md');
    expect(fs.readFileSync(long.contextFile!, 'utf8')).toContain('x'.repeat(100));
  });

  it('builds the Copilot arguments and cleans up its answer', () => {
    expect(checkInvocation('p').slice(0, 3)).toEqual(['-p', 'p', '--agent=cova-analyst']);
    expect(extractComment('```markdown\n## COVA Anforderungsprüfung\nx\n```')).toBe(
      '## COVA Anforderungsprüfung\nx\n',
    );
  });

  it('never posts without a terminal unless --yes is given', async () => {
    await expect(confirmAndPost(fakeClient(), page, draft, { interactive: false })).rejects.toThrow(/--yes/);
    await expect(confirmAndPost(fakeClient(), page, ' ', { yes: true })).rejects.toThrow(/empty/);
  });
});
