import { describe, expect, it } from 'vitest';

import { JiraClient, jiraSettings, jqlString, myTicketsJql } from '../src/index.js';
import { fakeFetch, jsonBody } from './fakeFetch.js';

const BASE = 'https://jira.placeholder.invalid';
const TOKEN = 'synthetic-jira-pat-0001';

/** Shapes as Jira Server / Data Center REST v2 returns them (synthetic values). */
const versions = [
  { id: '10100', name: '2026.11', released: true, archived: false, releaseDate: '2026-11-20' },
  { id: '10101', name: '2026.12', description: 'December release', released: false, archived: false },
  { id: '10050', name: 'old' },
];

function rawIssue(key: string, components: string[], labels: string[], status = 'In Progress') {
  return {
    id: String(10000 + Number(key.split('-')[1])),
    key,
    fields: {
      summary: `Summary of ${key}`,
      issuetype: { name: 'Story' },
      status: { name: status, statusCategory: { key: 'indeterminate' } },
      components: components.map((name) => ({ name })),
      labels,
      fixVersions: [{ name: '2026.12' }],
    },
  };
}

function client(routes: Parameters<typeof fakeFetch>[0]) {
  const fake = fakeFetch(routes);
  return {
    jira: new JiraClient({ baseUrl: BASE, token: TOKEN }, { fetchImpl: fake.fetch, env: {} }),
    calls: fake.calls,
  };
}

describe('jiraSettings', () => {
  it('reads URL and token, the stored token when JIRA_TOKEN is not set', () => {
    expect(jiraSettings({ JIRA_URL: `${BASE}/`, JIRA_TOKEN: 'env' }, 'stored')).toEqual({
      baseUrl: BASE,
      token: 'env',
    });
    expect(jiraSettings({ JIRA_URL: BASE }, 'stored')).toEqual({ baseUrl: BASE, token: 'stored' });
  });

  it('names what is missing', () => {
    expect(() => jiraSettings({})).toThrow(/JIRA_URL is not set/);
    expect(() => jiraSettings({ JIRA_URL: BASE })).toThrow(/No Jira token/);
  });
});

describe('jqlString', () => {
  it('quotes and escapes', () => {
    expect(jqlString('Release "A" \\ B')).toBe('"Release \\"A\\" \\\\ B"');
  });
});

describe('JiraClient', () => {
  it('reads the fix versions of a project with the PAT as bearer token', async () => {
    const { jira, calls } = client({ [`GET ${BASE}/rest/api/2/project/QA/versions`]: { body: versions } });
    expect(await jira.fixVersions('QA')).toEqual([
      {
        id: '10100',
        name: '2026.11',
        description: undefined,
        released: true,
        archived: false,
        releaseDate: '2026-11-20',
      },
      {
        id: '10101',
        name: '2026.12',
        description: 'December release',
        released: false,
        archived: false,
        releaseDate: undefined,
      },
      {
        id: '10050',
        name: 'old',
        description: undefined,
        released: false,
        archived: false,
        releaseDate: undefined,
      },
    ]);
    expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('reads all issues of a fix version, page by page', async () => {
    const first = Array.from({ length: 100 }, (_, index) => rawIssue(`QA-${index + 1}`, ['Cart'], ['web']));
    const { jira, calls } = client({
      [`POST ${BASE}/rest/api/2/search`]: [
        { body: { startAt: 0, maxResults: 100, total: 101, issues: first } },
        {
          body: {
            startAt: 100,
            maxResults: 100,
            total: 101,
            issues: [rawIssue('QA-101', ['Checkout', 'Cart'], [], 'Done')],
          },
        },
      ],
    });
    const issues = await jira.issuesOfFixVersion('QA', '2026.12');
    expect(issues).toHaveLength(101);
    expect(issues[100]).toEqual({
      key: 'QA-101',
      id: '10101',
      summary: 'Summary of QA-101',
      type: 'Story',
      status: 'Done',
      statusCategory: 'indeterminate',
      components: ['Checkout', 'Cart'],
      labels: [],
      fixVersions: ['2026.12'],
      url: `${BASE}/browse/QA-101`,
    });
    expect(jsonBody(calls[0])).toEqual({
      jql: 'project = "QA" AND fixVersion = "2026.12" ORDER BY key ASC',
      startAt: 0,
      maxResults: 100,
      fields: ['summary', 'issuetype', 'status', 'components', 'labels', 'fixVersions'],
    });
    expect(jsonBody(calls[1])).toMatchObject({ startAt: 100 });
  });

  it('stops on an empty page', async () => {
    const { jira } = client({
      [`POST ${BASE}/rest/api/2/search`]: { body: { startAt: 0, maxResults: 100, total: 5, issues: [] } },
    });
    expect(await jira.search('project = QA')).toEqual([]);
  });

  it('reads a single issue, also one with few fields', async () => {
    const { jira } = client({
      [`GET ${BASE}/rest/api/2/issue/QA-7?fields=summary,issuetype,status,components,labels,fixVersions`]: {
        body: { id: '1', key: 'QA-7' },
      },
    });
    expect(await jira.issue('QA-7')).toMatchObject({
      key: 'QA-7',
      summary: '',
      status: '?',
      components: [],
      labels: [],
      fixVersions: [],
    });
  });

  it('tests the connection and explains a rejected token without showing it', async () => {
    const { jira } = client({ [`GET ${BASE}/rest/api/2/myself`]: { body: { name: 'jdoe' } } });
    expect(await jira.currentUser()).toBe('jdoe');
    const rejected = client({
      [`GET ${BASE}/rest/api/2/myself`]: { status: 401, body: { message: `Bearer ${TOKEN} invalid` } },
    }).jira;
    const error = await rejected.currentUser().catch((caught: unknown) => caught);
    expect(String(error)).toMatch(/HTTP 401 .*personal access token/);
    expect(String(error)).not.toContain(TOKEN);
    const named = client({ [`GET ${BASE}/rest/api/2/myself`]: { body: { displayName: 'Jane Doe' } } }).jira;
    expect(await named.currentUser()).toBe('Jane Doe');
    const anonymous = client({ [`GET ${BASE}/rest/api/2/myself`]: { body: {} } }).jira;
    expect(await anonymous.currentUser()).toBe('?');
  });
});

describe('my tickets', () => {
  it('builds the JQL: assignee or test lead, project, fix version, open only', () => {
    expect(myTicketsJql()).toBe('assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC');
    expect(
      myTicketsJql({ testLeadField: 'Test-Verantwortlicher', projectKey: 'SHOP', fixVersion: '2026.12' }),
    ).toBe(
      '(assignee = currentUser() OR "Test-Verantwortlicher" = currentUser()) AND project = "SHOP" AND ' +
        'fixVersion = "2026.12" AND statusCategory != Done ORDER BY updated DESC',
    );
    expect(myTicketsJql({ includeDone: true })).toBe('assignee = currentUser() ORDER BY updated DESC');
  });

  it('finds the epic through the epic link field, the parent or an issue link', async () => {
    const withEpic = (key: string, fields: Record<string, unknown>) => {
      const issue = rawIssue(key, [], []);
      return { ...issue, fields: { ...issue.fields, ...fields } };
    };
    const { jira, calls } = client({
      [`GET ${BASE}/rest/api/2/field`]: {
        body: [
          { id: 'summary', name: 'Summary' },
          {
            id: 'customfield_10008',
            name: 'Epic Link',
            schema: { custom: 'com.pyxis.greenhopper.jira:gh-epic-link' },
          },
        ],
      },
      [`POST ${BASE}/rest/api/2/search`]: {
        body: {
          startAt: 0,
          maxResults: 100,
          total: 4,
          issues: [
            withEpic('SHOP-1', { customfield_10008: 'SHOP-90' }),
            withEpic('SHOP-2', { parent: { key: 'SHOP-91', fields: { issuetype: { name: 'Epic' } } } }),
            withEpic('SHOP-3', {
              issuelinks: [
                { outwardIssue: { key: 'SHOP-5', fields: { issuetype: { name: 'Bug' } } } },
                { inwardIssue: { key: 'SHOP-92', fields: { issuetype: { name: 'Epic' } } } },
              ],
            }),
            withEpic('SHOP-4', { parent: { key: 'SHOP-6', fields: { issuetype: { name: 'Story' } } } }),
          ],
        },
      },
    });
    const tickets = await jira.myTickets({ testLeadField: 'Test-Verantwortlicher' });
    expect(tickets.map((ticket) => [ticket.key, ticket.epic])).toEqual([
      ['SHOP-1', 'SHOP-90'],
      ['SHOP-2', 'SHOP-91'],
      ['SHOP-3', 'SHOP-92'],
      ['SHOP-4', undefined],
    ]);
    const search = JSON.parse(calls.at(-1)!.body!);
    expect(search.fields).toEqual(expect.arrayContaining(['parent', 'issuelinks', 'customfield_10008']));
    expect(search.jql).toContain('"Test-Verantwortlicher" = currentUser()');

    await jira.myTickets();
    expect(calls.filter((call) => call.url.endsWith('/field'))).toHaveLength(1); // asked once per client
  });

  it('works without Jira Software (no epic link field)', async () => {
    const { jira, calls } = client({
      [`GET ${BASE}/rest/api/2/field`]: { body: [{ id: 'summary', name: 'Summary' }] },
      [`POST ${BASE}/rest/api/2/search`]: {
        body: { startAt: 0, maxResults: 100, total: 1, issues: [rawIssue('SHOP-1', [], [])] },
      },
    });
    expect((await jira.myTickets())[0]!.epic).toBeUndefined();
    expect(JSON.parse(calls.at(-1)!.body!).fields).not.toContain(undefined);
  });

  it('reads one ticket with its epic and description', async () => {
    const raw = rawIssue('SHOP-1', [], []);
    const { jira, calls } = client({
      [`GET ${BASE}/rest/api/2/field`]: { body: [] },
      [`GET ${BASE}/rest/api/2/issue/SHOP-1?fields=summary,issuetype,status,components,labels,fixVersions,parent,issuelinks,description`]:
        {
          body: {
            ...raw,
            fields: {
              ...raw.fields,
              description: 'h2. Goal',
              parent: { key: 'SHOP-90', fields: { issuetype: { name: 'Epic' } } },
            },
          },
        },
    });
    expect(await jira.ticket('SHOP-1')).toMatchObject({
      key: 'SHOP-1',
      epic: 'SHOP-90',
      description: 'h2. Goal',
    });
    expect(calls).toHaveLength(2);
  });

  it('reads the Confluence pages linked to an epic', async () => {
    const { jira } = client({
      [`GET ${BASE}/rest/api/2/issue/SHOP-90/remotelink`]: {
        body: [
          {
            application: { type: 'com.atlassian.confluence', name: 'Confluence' },
            object: {
              url: 'https://wiki.placeholder.invalid/pages/viewpage.action?pageId=42',
              title: 'FA Checkout',
            },
          },
          { object: { url: 'https://wiki.placeholder.invalid/display/SHOP/Delivery' } },
          {
            application: { type: 'com.example.other' },
            object: { url: 'https://other.placeholder.invalid/x' },
          },
          { object: { title: 'no address' } },
        ],
      },
    });
    expect(await jira.requirementPages('SHOP-90')).toEqual([
      { title: 'FA Checkout', url: 'https://wiki.placeholder.invalid/pages/viewpage.action?pageId=42' },
      {
        title: 'https://wiki.placeholder.invalid/display/SHOP/Delivery',
        url: 'https://wiki.placeholder.invalid/display/SHOP/Delivery',
      },
    ]);
  });
});

describe('comments', () => {
  it('reads the comments of an issue and posts one', async () => {
    const { jira, calls } = client({
      [`GET ${BASE}/rest/api/2/issue/SHOP-1/comment?maxResults=1000`]: {
        body: {
          comments: [
            {
              id: '1',
              author: { displayName: 'Dana' },
              created: '2026-12-01T10:00:00.000+0100',
              body: 'Hello',
            },
            { id: '2', author: { name: 'bot' } },
          ],
        },
      },
      [`POST ${BASE}/rest/api/2/issue/SHOP-1/comment`]: { status: 201, body: { id: '77' } },
    });
    expect(await jira.comments('SHOP-1')).toEqual([
      { id: '1', author: 'Dana', created: '2026-12-01T10:00:00.000+0100', body: 'Hello' },
      { id: '2', author: 'bot', created: '', body: '' },
    ]);
    expect(await jira.addComment('SHOP-1', 'h2. Review')).toEqual({
      id: '77',
      url: `${BASE}/browse/SHOP-1?focusedCommentId=77#comment-77`,
    });
    expect(JSON.parse(calls.at(-1)!.body!)).toEqual({ body: 'h2. Review' });
  });

  it('names the fields, own ones of the company included', async () => {
    const { jira } = client({
      [`GET ${BASE}/rest/api/2/field`]: {
        body: [
          { id: 'summary', name: 'Summary' },
          { id: 'customfield_10200', name: 'Test-Verantwortlicher' },
        ],
      },
    });
    expect(await jira.fieldNames()).toEqual(['Summary', 'Test-Verantwortlicher']);
  });
});
