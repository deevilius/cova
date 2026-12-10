import { z } from 'zod';

import { type EnvironmentDefinition, type EnvironmentInput, environmentSchema } from './schema';

export class InvalidEnvironmentError extends Error {
  constructor(environmentName: string, details: string) {
    super(`Invalid environment definition "${environmentName}":\n${details}`);
    this.name = 'InvalidEnvironmentError';
  }
}

/**
 * Declares a test environment. Validates the definition eagerly, so that a typo
 * fails at configuration time with a readable message instead of in the middle of a test run.
 *
 * @example
 * export default defineEnvironment({
 *   name: 'staging',
 *   baseUrl: 'https://staging.example.com',
 *   credentials: { admin: { username: 'admin', password: secret('STAGING_ADMIN_PASSWORD') } },
 * });
 */
export function defineEnvironment(input: EnvironmentInput): EnvironmentDefinition {
  const result = environmentSchema.safeParse(input);

  if (!result.success) {
    const name = typeof input?.name === 'string' ? input.name : '<unnamed>';
    throw new InvalidEnvironmentError(name, z.prettifyError(result.error));
  }

  return result.data;
}
