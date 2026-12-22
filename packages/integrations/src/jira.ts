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
  /** Key of the epic the issue belongs to – set by {@link JiraClient.myTickets}, which asks for it. */
  epic?: string;
}

/** A comment on a Jira issue; the body is Jira wiki markup. */
export interface JiraComment {
  id: string;
  author: string;
  /** ISO time. */
  created: string;
  body: string;
}

/** A Confluence page linked to an issue (a remote link) – e.g. the business requirement (FA) of an epic. */
export interface RequirementPage {
  title: string;
  url: string;
}

/** Which tickets are "mine": assigned to me or naming me in the test lead field. */
export interface MyTicketsQuery {
  /** Name of the user field that holds the test lead, e.g. `Test-Verantwortlicher`; without it only the assignee. */
  testLeadField?: string;
  /** Only this Jira project, e.g. `SHOP`. */
  projectKey?: string;
  /** Only this fix version. */
  fixVersion?: string;
  /** Also tickets whose status is done. */
  includeDone?: boolean;
}

/** The JQL of {@link JiraClient.myTickets}: newest change first. */
export function myTicketsJql(query: MyTicketsQuery = {}): string {
  const mine = query.testLeadField?.trim()
    ? `(assignee = currentUser() OR ${jqlString(query.testLeadField.trim())} = currentUser())`
    : 'assignee = currentUser()';
  return (
    [
      mine,
      ...(query.projectKey ? [`project = ${jqlString(query.projectKey)}`] : []),
      ...(query.fixVersion ? [`fixVersion = ${jqlString(query.fixVersion)}`] : []),
      ...(query.includeDone ? [] : ['statusCategory != Done']),
    ].join(' AND ') + ' ORDER BY updated DESC'
  );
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
    parent?: { key: string; fields?: { issuetype?: { name?: string } } };
    issuelinks?: Array<{
      inwardIssue?: LinkedIssue;
      outwardIssue?: LinkedIssue;
    }>;
    [field: string]: unknown;
  };
}

interface LinkedIssue {
  key: string;
  fields?: { issuetype?: { name?: string } };
}

interface RawField {
  id: string;
  name: string;
  schema?: { custom?: string };
}

interface RawRemoteLink {
  application?: { type?: string; name?: string };
  object?: { url?: string; title?: string };
}

interface SearchResult {
  startAt: number;
  maxResults: number;
  total: number;
  issues: RawIssue[];
}

const ISSUE_FIELDS = 'summary,issuetype,status,components,labels,fixVersions';
const EPIC_LINK = 'com.pyxis.greenhopper.jira:gh-epic-link';

const isEpic = (issue: LinkedIssue | undefined) => issue?.fields?.issuetype?.name?.toLowerCase() === 'epic';

/** A remote link to a Confluence page: the application says so, or the address looks like one. */
function isConfluence(link: RawRemoteLink): boolean {
  const url = link.object?.url ?? '';
  return (
    /confluence/i.test(link.application?.type ?? '') ||
    /confluence/i.test(link.application?.name ?? '') ||
    /pageId=|\/display\/|\/wiki\/|confluence/i.test(url)
  );
}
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
    return this.searchWith(jql, ISSUE_FIELDS.split(','));
  }

  /**
   * My open tickets ({@link myTicketsJql}) with the key of their epic: the epic link field of Jira Software, the
   * parent when it is an epic, or a linked epic.
   */
  async myTickets(query: MyTicketsQuery = {}): Promise<JiraIssue[]> {
    const epicField = await this.epicLinkField();
    return this.searchWith(
      myTicketsJql(query),
      [...ISSUE_FIELDS.split(','), 'parent', 'issuelinks', ...(epicField ? [epicField] : [])],
      epicField,
    );
  }

  /** One ticket like {@link myTickets} finds it – with its epic – plus its description (Jira wiki markup). */
  async ticket(key: string): Promise<JiraIssue & { description: string }> {
    const epicField = await this.epicLinkField();
    const fields = [
      ...ISSUE_FIELDS.split(','),
      'parent',
      'issuelinks',
      'description',
      ...(epicField ? [epicField] : []),
    ];
    const raw = await this.http.json<RawIssue>(
      'GET',
      `/rest/api/2/issue/${encodeURIComponent(key)}?fields=${fields.join(',')}`,
      { what: `Jira issue ${key}` },
    );
    const description = raw.fields?.description;
    return {
      ...this.toIssue(raw, epicField),
      description: typeof description === 'string' ? description : '',
    };
  }

  /** The comments of an issue, oldest first. */
  async comments(key: string): Promise<JiraComment[]> {
    const page = await this.http.json<{
      comments?: Array<{
        id: string;
        author?: { displayName?: string; name?: string };
        created?: string;
        body?: string;
      }>;
    }>('GET', `/rest/api/2/issue/${encodeURIComponent(key)}/comment?maxResults=1000`, {
      what: `comments of ${key}`,
    });
    return (page.comments ?? []).map((comment) => ({
      id: comment.id,
      author: comment.author?.displayName ?? comment.author?.name ?? '?',
      created: comment.created ?? '',
      body: comment.body ?? '',
    }));
  }

  /** Posts a comment (Jira wiki markup) and returns its id and a link to it. */
  async addComment(key: string, body: string): Promise<{ id: string; url: string }> {
    const posted = await this.http.json<{ id: string }>(
      'POST',
      `/rest/api/2/issue/${encodeURIComponent(key)}/comment`,
      { body: { body }, what: `comment on ${key}` },
    );
    return {
      id: posted.id,
      url: `${this.settings.baseUrl}/browse/${key}?focusedCommentId=${posted.id}#comment-${posted.id}`,
    };
  }

  /** The Confluence pages linked to an issue – for an epic, its business requirement (FA). */
  async requirementPages(key: string): Promise<RequirementPage[]> {
    const links = await this.http.json<RawRemoteLink[]>(
      'GET',
      `/rest/api/2/issue/${encodeURIComponent(key)}/remotelink`,
      { what: `remote links of ${key}` },
    );
    return links
      .filter((link) => link.object?.url && isConfluence(link))
      .map((link) => ({ title: link.object?.title || link.object!.url!, url: link.object!.url! }));
  }

  private epicField?: Promise<string | undefined>;

  private fields(): Promise<RawField[]> {
    return this.http.json<RawField[]>('GET', '/rest/api/2/field', { what: 'Jira fields' });
  }

  /** The names of all fields, own ones of the company included. */
  async fieldNames(): Promise<string[]> {
    return (await this.fields()).map(({ name }) => name);
  }

  /** Id of the "Epic Link" field (Jira Software), once per client; undefined without Jira Software. */
  private epicLinkField(): Promise<string | undefined> {
    this.epicField ??= this.fields().then(
      (fields) => fields.find((field) => field.schema?.custom === EPIC_LINK)?.id,
    );
    return this.epicField;
  }

  private async searchWith(jql: string, fields: string[], epicField?: string): Promise<JiraIssue[]> {
    const issues: JiraIssue[] = [];
    let startAt = 0;
    for (;;) {
      const page = await this.http.json<SearchResult>('POST', '/rest/api/2/search', {
        body: { jql, startAt, maxResults: PAGE_SIZE, fields },
        what: 'Jira search',
      });
      issues.push(...page.issues.map((issue) => this.toIssue(issue, epicField)));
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

  private toIssue(raw: RawIssue, epicField?: string): JiraIssue {
    const fields = raw.fields ?? {};
    const linked = (fields.issuelinks ?? [])
      .map((link) => link.outwardIssue ?? link.inwardIssue)
      .find((issue) => isEpic(issue));
    const epicLink = epicField ? fields[epicField] : undefined;
    const epic =
      (typeof epicLink === 'string' && epicLink) ||
      (isEpic(fields.parent) ? fields.parent!.key : undefined) ||
      linked?.key;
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
      ...(epic ? { epic } : {}),
    };
  }
}
