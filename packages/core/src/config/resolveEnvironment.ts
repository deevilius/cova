import { type Resolved, resolveSecrets } from './secrets';
import type { EnvironmentDefinition } from './schema';

export type ResolvedEnvironment = Resolved<EnvironmentDefinition> & {
  /** `apiUrl` if defined, otherwise `baseUrl`. */
  readonly apiBaseUrl: string;
};

/**
 * Turns an environment definition into the runtime view used by tests:
 * secret references become lazily resolved strings.
 */
export function resolveEnvironment(
  definition: EnvironmentDefinition,
  source: NodeJS.ProcessEnv = process.env,
): ResolvedEnvironment {
  const resolved = resolveSecrets(definition, definition.name, source);

  return Object.defineProperty(resolved, 'apiBaseUrl', {
    enumerable: true,
    value: definition.apiUrl ?? definition.baseUrl,
  }) as ResolvedEnvironment;
}
