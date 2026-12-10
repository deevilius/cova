import type { ResolvedEnvironment } from '../../../config/resolveEnvironment';
import { MissingSecretError } from '../../../config/secrets';
import { DEFAULT_DATABASE_ALIAS } from './QueryOracleDatabase';

/**
 * Returns why a database can't be used in an environment (not configured, secrets missing),
 * or `undefined` if it is usable. Handy for `test.skip()`.
 *
 * @example
 * test.skip(({ env }) => Boolean(databaseUnavailable(env)), 'needs the main database');
 */
export function databaseUnavailable(
  env: ResolvedEnvironment,
  alias: string = DEFAULT_DATABASE_ALIAS,
): string | undefined {
  const database = env.databases[alias];
  if (!database) {
    return `database "${alias}" is not configured in environment "${env.name}"`;
  }
  try {
    void database.connectString;
    void database.user;
    void database.password;
  } catch (error) {
    if (error instanceof MissingSecretError) {
      return error.message;
    }
    throw error;
  }
  return undefined;
}
