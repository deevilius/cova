import { describeEnvironments, findEnvironment } from './environmentCatalog';
import type { EnvironmentDefinition } from './schema';

/**
 * Picks the environments to run, based on a comma-separated selector such as
 * `TEST_ENV=staging` or `TEST_ENV=staging,prod` or `TEST_ENV=all`.
 * Without a selector, the first environment is used. Names of an environment pattern (`withEnvironmentPattern`)
 * work too; `all` stands for the listed environments only.
 */
export function selectEnvironments(
  environments: EnvironmentDefinition[],
  selector: string | undefined,
): EnvironmentDefinition[] {
  if (environments.length === 0) {
    throw new Error('No environments defined. Pass at least one environment to defineCovaConfig().');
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

  const selected = [...new Set(requested)].map((name) => ({
    name,
    found: findEnvironment(environments, name),
  }));
  const unknown = selected.filter(({ found }) => !found).map(({ name }) => name);
  if (unknown.length > 0) {
    throw new Error(
      `Unknown environment(s): ${unknown.join(', ')}. Available: ${describeEnvironments(environments)}`,
    );
  }

  return [
    ...environments.filter((environment) => requested.includes(environment.name)),
    ...selected.flatMap(({ name, found }) => (found && !names.includes(name) ? [found] : [])),
  ];
}
