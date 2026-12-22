import { type Fetch, HttpClient } from '@comdirect-qa/cova-integrations';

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

/**
 * The HTTP client of the integrations (time limit, proxy and certificate hints, tokens redacted) with the sign-in and
 * the hints of Confluence.
 */
export function confluenceHttp(settings: ConfluenceSettings, fetchImpl?: Fetch): HttpClient {
  const cloud = settings.flavor === 'cloud';
  const basic = Buffer.from(`${settings.email}:${settings.token}`).toString('base64');
  return new HttpClient({
    service: 'Confluence',
    baseUrl: settings.baseUrl,
    headers: () => ({
      Authorization: cloud ? `Basic ${basic}` : `Bearer ${settings.token}`,
      // Server / Data Center: personal access tokens need no XSRF check for REST calls
      'X-Atlassian-Token': 'no-check',
    }),
    secrets: [settings.token, ...(cloud ? [basic] : [])],
    hints: {
      401: cloud
        ? 'check CONFLUENCE_EMAIL and CONFLUENCE_TOKEN (an Atlassian API token).'
        : 'check CONFLUENCE_TOKEN (a personal access token from your Confluence profile).',
      403: 'your user may not do this – ask for the permission in the space (view / add comments).',
      404: 'not found – check the page id or URL; you may also lack the permission to see it.',
    },
    ...(fetchImpl ? { fetchImpl } : {}),
  });
}

export function notFound(ref: PageRef): ConfluenceError {
  return new ConfluenceError(
    `Confluence: ${describeRef(ref)} not found – check the URL, or the id and your permission.`,
  );
}
