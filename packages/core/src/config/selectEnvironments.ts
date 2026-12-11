import type { EnvironmentDefinition } from './schema';

/**
 * Picks the environments to run, based on a comma-separated selector such as
 * `TEST_ENV=staging` or `TEST_ENV=staging,prod` or `TEST_ENV=all`.
 * Without a selector, the first environment is used.
 */
export function selectEnvironments(
  environments: EnvironmentDefinition[],
  selector: string | undefined,
): EnvironmentDefinition[] {
  if (environments.length === 0) {
    throw new Error('No environments defined. Pass at least one environment to defineVoightConfig().');
  }

  const names = environments.map((environment) => environment.name);
  const duplicates = names.filter((name, index) => names.indexOf(name) !== index);
  if (duplicates.length > 0) {
    throw new Error(`Environment names must be unique, duplicates: ${[...new Set(duplicates)].join(', ')}`);
  }

  const requested = (selector ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);

  if (requested.length === 0) {
    return [environments[0]];
  }

  if (requested.includes('all')) {
    return environments;
  }

  const unknown = requested.filter((name) => !names.includes(name));
  if (unknown.length > 0) {
    throw new Error(`Unknown environment(s): ${unknown.join(', ')}. Available: ${names.join(', ')}, all`);
  }

  return environments.filter((environment) => requested.includes(environment.name));
}
