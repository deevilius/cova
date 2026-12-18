import { describe, expect, it } from 'vitest';

import { JiraClient, jiraSettings, jqlString } from '../src/index.js';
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
