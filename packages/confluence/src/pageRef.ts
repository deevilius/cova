import { ConfluenceError } from './errors.js';

/** A Confluence page as the tester gives it: by id, or by space and title (`/display/KEY/Title` on Server). */
export type PageRef = { id: string } | { spaceKey: string; title: string };

/**
 * Parses what the tester typed: a page id (`123456`) or a page URL.
 *
 * - Server / Data Center: `…/pages/viewpage.action?pageId=123`, `…/display/KEY/Page+Title`
 * - Cloud: `…/wiki/spaces/KEY/pages/123/Page+Title`
 *
 * Tiny links (`/x/AbC`) cannot be resolved through the REST API, so they end in an error asking for the id.
 */
export function parsePageRef(input: string): PageRef {
  const value = input.trim();
  if (/^\d+$/.test(value)) {
    return { id: value };
  }

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new ConfluenceError(`"${input}" is neither a Confluence page id nor a page URL.`);
  }

  const pageId = url.searchParams.get('pageId');
  if (pageId && /^\d+$/.test(pageId)) {
    return { id: pageId };
  }
  const cloud = /\/spaces\/[^/]+\/pages\/(\d+)/.exec(url.pathname);
  if (cloud) {
    return { id: cloud[1]! };
  }
  const display = /\/display\/([^/]+)\/([^/?#]+)/.exec(url.pathname);
  if (display) {
    return { spaceKey: decode(display[1]!), title: decode(display[2]!) };
  }
  if (/\/x\/[^/]+/.test(url.pathname)) {
    throw new ConfluenceError(
      'Short links (/x/…) cannot be resolved. Open the page and use its full URL or its page id ' +
        '(page menu "…" → "Page information").',
    );
  }
  throw new ConfluenceError(`Cannot find a page id in ${value}. Use the full page URL or the page id.`);
}

function decode(part: string): string {
  return decodeURIComponent(part.replace(/\+/g, ' '));
}

/** Human-readable form of a reference, for messages. */
export function describeRef(ref: PageRef): string {
  return 'id' in ref ? `page ${ref.id}` : `"${ref.title}" in space ${ref.spaceKey}`;
}
