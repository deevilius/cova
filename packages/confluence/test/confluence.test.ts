import { describe, expect, it, vi } from 'vitest';

import {
  CloudClient,
  ConfluenceError,
  confluenceSettings,
  isCovaComment,
  markdownToStorage,
  parsePageRef,
  ServerClient,
  storageToMarkdown,
} from '../src/index.js';

describe('parsePageRef', () => {
  it('reads page ids and the URL forms of Server and Cloud', () => {
    expect(parsePageRef('123456')).toEqual({ id: '123456' });
    expect(parsePageRef('https://confluence.example.com/pages/viewpage.action?pageId=42')).toEqual({
      id: '42',
    });
    expect(parsePageRef('https://acme.atlassian.net/wiki/spaces/QA/pages/987/Order+Entry')).toEqual({
      id: '987',
    });
    expect(parsePageRef('https://confluence.example.com/display/QA/Caf%C3%A9+Orders')).toEqual({
      spaceKey: 'QA',
      title: 'Café Orders',
    });
  });

  it('explains short links and rejects anything else', () => {
    expect(() => parsePageRef('https://confluence.example.com/x/AbC1')).toThrow(/page id/);
    expect(() => parsePageRef('order entry')).toThrow(ConfluenceError);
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
              body: { storage: { value: '<p>Answer</p>' } },
              history: { createdBy: { displayName: 'Author' }, createdDate: '2026-12-02T10:00:00Z' },
              ancestors: [
                { id: '42', type: 'page' },
                { id: '1', type: 'comment' },
              ],
            },
            {
              id: '1',
              type: 'comment',
              title: '',
              body: { storage: { value: '<h2>COVA requirements review</h2><p>…</p>' } },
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
      ['2', '1', 'Author', false],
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

  it('gives up after a time limit and never shows the token', async () => {
    let signal: AbortSignal | null | undefined;
    const impl: typeof fetch = async (_url, init) => {
      signal = init?.signal;
      throw Object.assign(new TypeError('fetch failed'), { cause: { message: 'proxy refused s3cret-pat' } });
    };
    const client = new ServerClient({ ...settings, token: 's3cret-pat' }, impl);
    const failure = await client.currentUser().catch((error: Error) => error);
    expect(signal).toBeInstanceOf(AbortSignal);
    expect(failure).toMatchObject({ name: 'IntegrationError', service: 'Confluence' });
    expect((failure as Error).message).toContain('Cannot reach https://wiki.example.com');
    expect((failure as Error).message).not.toContain('s3cret-pat');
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
            body: { storage: { value: '<p>Answer</p>' } },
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
      '<h1>Order</h1><p>The order is confirmed <strong>promptly</strong>&nbsp;&amp; saved.</p>' +
      '<ul><li>AC 1<ul><li>Detail</li></ul></li><li>AC 2</li></ul>' +
      '<table><tbody><tr><th>Field</th><th>Rule</th></tr><tr><td>Quantity</td><td><p>1 | 999</p></td></tr></tbody></table>' +
      '<ac:structured-macro ac:name="info"><ac:parameter ac:name="title">Note</ac:parameter>' +
      '<ac:rich-text-body><p>tbd</p></ac:rich-text-body></ac:structured-macro>' +
      '<p>See <ac:structured-macro ac:name="jira"><ac:parameter ac:name="key">QA-1</ac:parameter></ac:structured-macro> and ' +
      '<ac:link><ri:page ri:content-title="Glossary" /></ac:link>.</p>' +
      '<ac:structured-macro ac:name="toc" />';
    expect(storageToMarkdown(storage)).toBe(
      [
        '# Order',
        '',
        'The order is confirmed **promptly** & saved.',
        '',
        '- AC 1',
        '  - Detail',
        '- AC 2',
        '',
        '| Field | Rule |',
        '| --- | --- |',
        '| Quantity | 1 \\| 999 |',
        '',
        '> **INFO: Note**',
        '> tbd',
        '',
        'See [Jira: QA-1] and [Page: Glossary].',
        '',
      ].join('\n'),
    );
  });

  it('turns the review comment into storage format', () => {
    const markdown = [
      '## COVA requirements review',
      '',
      'Reviewed by Erika · 2026-12-14',
      '',
      '| Criterion | Status |',
      '| --- | --- |',
      '| A1 <vague> | ⚠️ |',
      '',
      '### Questions',
      '',
      '1. **A1** – “promptly” – How fast?',
      '2. `T2` [Jira](https://jira.example.com/browse/QA-1)',
    ].join('\n');
    expect(markdownToStorage(markdown)).toBe(
      '<h2>COVA requirements review</h2><p>Reviewed by Erika · 2026-12-14</p>' +
        '<table><tbody><tr><th>Criterion</th><th>Status</th></tr><tr><td>A1 &lt;vague&gt;</td><td>⚠️</td></tr></tbody></table>' +
        '<h3>Questions</h3><ol><li><strong>A1</strong> – “promptly” – How fast?</li>' +
        '<li><code>T2</code> <a href="https://jira.example.com/browse/QA-1">Jira</a></li></ol>',
    );
    expect(isCovaComment(markdownToStorage(markdown))).toBe(true);
    expect(isCovaComment('<p>Thanks!</p>')).toBe(false);
    // comments of earlier COVA versions still count as COVA comments
    expect(isCovaComment('<h2>COVA Anforderungsprüfung</h2><p>…</p>')).toBe(true);
  });
});

describe('ConfluenceError', () => {
  it('is named so that callers can tell it from bugs', () => {
    const error = new ConfluenceError('nope');
    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ConfluenceError');
  });
});
