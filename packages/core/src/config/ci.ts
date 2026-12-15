/**
 * Whether the tests run on a CI server, read from the `CI` variable. Empty, `false` and `0` (any case) mean
 * "not on CI", so `CI=false` can switch CI behaviour off locally.
 */
export function isRunningOnCI(env: Record<string, string | undefined> = process.env): boolean {
  const normalized = (env.CI ?? '').trim().toLowerCase();
  return normalized !== '' && normalized !== 'false' && normalized !== '0';
}
