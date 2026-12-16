import { ConfluenceError } from './errors.js';
import { storageToText } from './convert.js';
import { describeRef, type PageRef } from './pageRef.js';

/** The first line of every review comment COVA posts – how COVA recognises its own comments. */
export const COVA_COMMENT_TITLE = 'COVA requirements review';

/** Titles of review comments posted by earlier COVA versions, still recognised as COVA comments. */
export const LEGACY_COVA_COMMENT_TITLES: readonly string[] = ['COVA Anforderungsprüfung'];

export interface Page {
  id: string;
  title: string;
  spaceKey?: string;
  version: number;
  /** Browser URL of the page. */
  url: string;
  /** Body in storage format (XHTML). */
  storage: string;
}

export interface Comment {
  id: string;
  /** Id of the comment this one answers; undefined for a top-level comment. */
  parentId?: string;
  author: string;
  created: string;
  storage: string;
  /** Posted by COVA (starts with {@link COVA_COMMENT_TITLE}). */
  isCova: boolean;
}

export interface PostedComment {
  id: string;
  url: string;
}

/** What COVA needs from Confluence – implemented for Server / Data Center and for Cloud. */
export interface ConfluenceClient {
  readonly flavor: Flavor;
  getPage(ref: PageRef): Promise<Page>;
  /** Page comments, replies included, oldest first. */
  listComments(pageId: string): Promise<Comment[]>;
  addComment(pageId: string, storage: string): Promise<PostedComment>;
  /** Display name of the user the token belongs to – a connection test. */
  currentUser(): Promise<string>;
}

export type Flavor = 'server' | 'cloud';

export interface ConfluenceSettings {
  flavor: Flavor;
  /** Base URL without trailing slash, e.g. `https://confluence.example.com` or `https://acme.atlassian.net`. */
  baseUrl: string;
  token: string;
  /** Cloud only: the Atlassian account e-mail the API token belongs to. */
  email?: string;
}

export const CONFLUENCE_VARIABLES = [
  'CONFLUENCE_URL',
  'CONFLUENCE_TOKEN',
  'CONFLUENCE_EMAIL',
  'CONFLUENCE_FLAVOR',
];

/**
 * Reads the Confluence settings from environment variables:
 * `CONFLUENCE_URL`, `CONFLUENCE_TOKEN` (Server: personal access token, Cloud: API token),
 * `CONFLUENCE_EMAIL` (Cloud only) and optionally `CONFLUENCE_FLAVOR=server|cloud`
 * (default: `cloud` for `*.atlassian.net`, else `server`).
 */
export function confluenceSettings(env: NodeJS.ProcessEnv = process.env): ConfluenceSettings {
  const missing = (name: string) =>
    new ConfluenceError(
      `${name} is not set. Put CONFLUENCE_URL and CONFLUENCE_TOKEN (Cloud: also CONFLUENCE_EMAIL) into the ` +
        '.env file in the repository root (see .env.example) – more: cova docs requirements',
    );
  const rawUrl = env.CONFLUENCE_URL?.trim();
  if (!rawUrl) {
    throw missing('CONFLUENCE_URL');
  }
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new ConfluenceError(
      `CONFLUENCE_URL "${rawUrl}" is not a URL (e.g. https://confluence.example.com).`,
    );
  }
  const token = env.CONFLUENCE_TOKEN?.trim();
  if (!token) {
    throw missing('CONFLUENCE_TOKEN');
  }
  const configured = env.CONFLUENCE_FLAVOR?.trim().toLowerCase();
  if (configured && configured !== 'server' && configured !== 'cloud') {
    throw new ConfluenceError(`CONFLUENCE_FLAVOR must be "server" or "cloud", not "${configured}".`);
  }
  const flavor: Flavor =
    (configured as Flavor | undefined) ?? (url.hostname.endsWith('.atlassian.net') ? 'cloud' : 'server');
  let baseUrl = `${url.origin}${url.pathname}`.replace(/\/+$/, '');
  if (flavor === 'cloud') {
    baseUrl = baseUrl.replace(/\/wiki$/, '');
  }
  const email = env.CONFLUENCE_EMAIL?.trim() || undefined;
  if (flavor === 'cloud' && !email) {
    throw missing('CONFLUENCE_EMAIL');
  }
  return { flavor, baseUrl, token, email };
}

export function isCovaComment(storage: string): boolean {
  const text = storageToText(storage);
  return [COVA_COMMENT_TITLE, ...LEGACY_COVA_COMMENT_TITLES].some((title) => text.startsWith(title));
}

export type Fetch = typeof fetch;

/** JSON over HTTP with the error messages a tester can act on. The token never appears in a message. */
export class Http {
  constructor(
    private readonly settings: ConfluenceSettings,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  get authorization(): string {
    return this.settings.flavor === 'cloud'
      ? `Basic ${Buffer.from(`${this.settings.email}:${this.settings.token}`).toString('base64')}`
      : `Bearer ${this.settings.token}`;
  }

  /** `path` is relative to the base URL (`/rest/api/…`) or absolute. */
  async request<T>(method: 'GET' | 'POST', path: string, body?: unknown, what = 'Confluence'): Promise<T> {
    const url = /^https?:/.test(path) ? path : `${this.settings.baseUrl}${path}`;
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: this.authorization,
          Accept: 'application/json',
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          // Server / Data Center: personal access tokens need no XSRF check for REST calls
          'X-Atlassian-Token': 'no-check',
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      const cause = (error as { cause?: { code?: string; message?: string } }).cause;
      const detail = cause?.code ?? cause?.message ?? (error as Error).message;
      const certificate = /CERT|SELF_SIGNED|UNABLE_TO_VERIFY/i.test(String(detail));
      throw new ConfluenceError(
        `Cannot reach ${this.settings.baseUrl} (${detail}).` +
          (certificate
            ? ' The server certificate is not trusted: point NODE_EXTRA_CA_CERTS to the company CA file.'
            : ' Check CONFLUENCE_URL, VPN and proxy (Node 24: NODE_USE_ENV_PROXY=1 uses HTTPS_PROXY).'),
      );
    }
    if (!response.ok) {
      throw new ConfluenceError(await this.describeError(response, what));
    }
    const text = await response.text();
    return (text ? JSON.parse(text) : {}) as T;
  }

  private async describeError(response: Response, what: string): Promise<string> {
    const hint: Record<number, string> = {
      401:
        this.settings.flavor === 'cloud'
          ? 'check CONFLUENCE_EMAIL and CONFLUENCE_TOKEN (an Atlassian API token).'
          : 'check CONFLUENCE_TOKEN (a personal access token from your Confluence profile).',
      403: 'your user may not do this – ask for the permission in the space (view / add comments).',
      404: 'not found – check the page id or URL; you may also lack the permission to see it.',
    };
    let message = '';
    try {
      const body = (await response.json()) as { message?: string; errors?: { title?: string }[] };
      message = body.message ?? body.errors?.map((error) => error.title).join('; ') ?? '';
    } catch {
      // not JSON (e.g. a login page from a proxy)
    }
    return (
      `${what}: HTTP ${response.status}${message ? ` – ${message}` : ''}` +
      (hint[response.status] ? ` – ${hint[response.status]}` : '')
    );
  }
}

export function notFound(ref: PageRef): ConfluenceError {
  return new ConfluenceError(
    `Confluence: ${describeRef(ref)} not found – check the URL, or the id and your permission.`,
  );
}
