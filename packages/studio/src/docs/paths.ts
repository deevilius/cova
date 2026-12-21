// Paths of the docs screen, without the bundled pages: the start page links into the docs without loading them.

/** The page `/docs` opens. */
export const firstDocSlug = 'guide/quick-start';

export function docPath(slug: string, hash?: string): string {
  return `/docs/${slug}${hash ? `#${hash}` : ''}`;
}

/** The slug of a Studio path below /docs, e.g. `/docs/guide/ci` → `guide/ci`; `/docs` → the first page. */
export function slugOfPath(path: string): string {
  const slug = path.replace(/^\/docs\/?/, '').replace(/\/$/, '');
  return slug || firstDocSlug;
}
