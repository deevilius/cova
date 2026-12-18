import { IntegrationError } from './errors.js';
import { baseUrlOf, type Fetch, HttpClient, type Log } from './http.js';

export interface JiraSettings {
  /** Base URL without trailing slash, e.g. `https://jira.example.com`. */
  baseUrl: string;
  /** Personal access token (Jira Server / Data Center profile → Personal Access Tokens). */
  token: string;
}

export const JIRA_VARIABLES = ['JIRA_URL', 'JIRA_TOKEN'];

/**
 * Jira settings from `JIRA_URL` and `JIRA_TOKEN`; `token` (e.g. from the credential store) is used when `JIRA_TOKEN`
 * is not set.
 */
export function jiraSettings(env: NodeJS.ProcessEnv = process.env, token?: string): JiraSettings {
  const url = env.JIRA_URL?.trim();
  if (!url) {
    throw new IntegrationError('JIRA_URL is not set (e.g. https://jira.example.com).', 'Jira');
  }
  const secret = env.JIRA_TOKEN?.trim() || token?.trim();
  if (!secret) {
    throw new IntegrationError(
      'No Jira token: enter your personal access token in the COVA settings (or set JIRA_TOKEN).',
      'Jira',
    );
  }
  return { baseUrl: baseUrlOf(url, 'JIRA_URL', 'Jira'), token: secret };
}

/** A Jira fix version – the release of a project. */
export interface FixVersion {
  id: string;
  name: string;
  description?: string;
  released: boolean;
  archived: boolean;
  /** `YYYY-MM-DD` */
  releaseDate?: string;
}

/** A Jira issue with what COVA maps to the test library: components, labels, status. */
export interface JiraIssue {
  key: string;
  id: string;
  summary: string;
  type?: string;
  status: string;
  /** Status category: `new`, `indeterminate`, `done`. */
  statusCategory?: string;
  components: string[];
  labels: string[];
  fixVersions: string[];
  /** Browser URL of the issue. */
  url: string;
}

interface RawVersion {
  id: string;
  name: string;
  description?: string;
  released?: boolean;
  archived?: boolean;
  releaseDate?: string;
}

interface RawIssue {
  id: string;
  key: string;
  fields?: {
    summary?: string;
    issuetype?: { name?: string };
    status?: { name?: string; statusCategory?: { key?: string } };
    components?: { name: string }[];
    labels?: string[];
    fixVersions?: { name: string }[];
  };
}

interface SearchResult {
  startAt: number;
  maxResults: number;
  total: number;
  issues: RawIssue[];
}

const ISSUE_FIELDS = 'summary,issuetype,status,components,labels,fixVersions';
const PAGE_SIZE = 100;

/** Quotes a value for JQL. */
export function jqlString(value: string): string {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export interface JiraClientOptions {
  fetchImpl?: Fetch;
  timeoutMs?: number;
  env?: NodeJS.ProcessEnv;
  log?: Log;
}

/** Jira Server / Data Center, REST API v2 with a personal access token (Bearer). */
export class JiraClient {
  private readonly http: HttpClient;

  constructor(
    private readonly settings: JiraSettings,
    options: JiraClientOptions = {},
  ) {
    this.http = new HttpClient({
      service: 'Jira',
      baseUrl: settings.baseUrl,
      headers: () => ({ Authorization: `Bearer ${settings.token}` }),
      secrets: [settings.token],
      hints: {
        401: 'check your Jira token (a personal access token from your Jira profile); it may have expired.',
      },
      ...options,
    });
  }

  /** Display name of the token's user – a connection test. */
  async currentUser(): Promise<string> {
    const user = await this.http.json<{ displayName?: string; name?: string }>('GET', '/rest/api/2/myself');
    return user.displayName ?? user.name ?? '?';
  }

  /** Fix versions of a project, in Jira's order (oldest first). */
  async fixVersions(projectKey: string): Promise<FixVersion[]> {
    const versions = await this.http.json<RawVersion[]>(
      'GET',
      `/rest/api/2/project/${encodeURIComponent(projectKey)}/versions`,
      { what: `Jira project ${projectKey}` },
    );
    return versions.map((version) => ({
      id: version.id,
      name: version.name,
      description: version.description || undefined,
      released: version.released ?? false,
      archived: version.archived ?? false,
      releaseDate: version.releaseDate,
    }));
  }

  /** All issues of a fix version of a project, with components, labels and status. */
  async issuesOfFixVersion(projectKey: string, fixVersion: string): Promise<JiraIssue[]> {
    return this.search(
      `project = ${jqlString(projectKey)} AND fixVersion = ${jqlString(fixVersion)} ORDER BY key ASC`,
    );
  }

  /** Issues found by a JQL query, all pages. */
  async search(jql: string): Promise<JiraIssue[]> {
    const issues: JiraIssue[] = [];
    let startAt = 0;
    for (;;) {
      const page = await this.http.json<SearchResult>('POST', '/rest/api/2/search', {
        body: { jql, startAt, maxResults: PAGE_SIZE, fields: ISSUE_FIELDS.split(',') },
        what: 'Jira search',
      });
      issues.push(...page.issues.map((issue) => this.toIssue(issue)));
      startAt += page.issues.length;
      if (page.issues.length === 0 || startAt >= page.total) {
        return issues;
      }
    }
  }

  async issue(key: string): Promise<JiraIssue> {
    const raw = await this.http.json<RawIssue>(
      'GET',
      `/rest/api/2/issue/${encodeURIComponent(key)}?fields=${ISSUE_FIELDS}`,
      { what: `Jira issue ${key}` },
    );
    return this.toIssue(raw);
  }

  private toIssue(raw: RawIssue): JiraIssue {
    const fields = raw.fields ?? {};
    return {
      key: raw.key,
      id: raw.id,
      summary: fields.summary ?? '',
      type: fields.issuetype?.name,
      status: fields.status?.name ?? '?',
      statusCategory: fields.status?.statusCategory?.key,
      components: (fields.components ?? []).map((component) => component.name),
      labels: fields.labels ?? [],
      fixVersions: (fields.fixVersions ?? []).map((version) => version.name),
      url: `${this.settings.baseUrl}/browse/${raw.key}`,
    };
  }
}
