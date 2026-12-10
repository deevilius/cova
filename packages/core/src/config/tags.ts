/**
 * Why a test with the given tags must not run in an environment, or `undefined` if it may run.
 * Backs the project-level `grep`/`grepInvert`, which `--grep` on the command line could otherwise bypass.
 */
export function tagRestriction(
  testTags: string[],
  environment: { name: string; onlyTags: string[]; excludeTags: string[] },
): string | undefined {
  const excluded = testTags.filter((tag) => environment.excludeTags.includes(tag));
  if (excluded.length > 0) {
    return `tests tagged ${excluded.join(', ')} are excluded in environment "${environment.name}"`;
  }
  if (environment.onlyTags.length > 0 && !testTags.some((tag) => environment.onlyTags.includes(tag))) {
    return `environment "${environment.name}" only runs tests tagged ${environment.onlyTags.join(' or ')}`;
  }
  return undefined;
}
