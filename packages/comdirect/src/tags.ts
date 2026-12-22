/**
 * Tag conventions of the comdirect test projects. Use them in test titles or `{ tag: [...] }`.
 *
 * - `smoke` – fast check that a system is up, runs after every deployment
 * - `regression` – full functional regression
 * - `prodSafe` – read-only, no side effects, uses only dedicated test customers: the **only** tests allowed in production
 * - `destructive` – creates orders, transfers or changes master data; never in production
 * - `a11y` – accessibility checks (BFSG / WCAG 2.1 AA)
 * - `next` – for the coming release: does not run on test19, which has the release in production
 * - `outgoing` – behaviour the coming release changes: runs only on test19, deleted after the release
 *
 * `next` and `outgoing` come in addition to the other tags; `cova release finish` clears them after a release.
 */
export const Tags = {
  smoke: '@smoke',
  regression: '@regression',
  prodSafe: '@prod-safe',
  destructive: '@destructive',
  a11y: '@a11y',
  next: '@next',
  outgoing: '@outgoing',
} as const;

export type Tag = (typeof Tags)[keyof typeof Tags];
