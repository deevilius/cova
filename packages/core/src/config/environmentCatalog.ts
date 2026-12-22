import type { EnvironmentDefinition } from './schema';

/** Environments that follow a naming pattern and are created when somebody asks for them, e.g. `test00` … `test99`. */
export interface EnvironmentPattern {
  /** All names of the pattern. */
  names: readonly string[];
  /** The pattern in messages, e.g. `testxx`. */
  label: string;
  /** Names worth offering besides the listed ones, e.g. the environments of the own team. `all` leaves them out. */
  suggested?: readonly string[];
  /** Creates the environment with this name (one of {@link names}). */
  create(name: string): EnvironmentDefinition;
}

// a registered symbol: the CLI, the server and the Playwright process each load their own copy of this module
const PATTERN = Symbol.for('@comdirect-qa/cova-core/environment-pattern');

type WithPattern = readonly EnvironmentDefinition[] & { [PATTERN]?: EnvironmentPattern };

/**
 * A list of environments that knows more than it lists: `listed` is what overviews, Studio and `--stage all` show and
 * run, every other name of the `pattern` works as soon as it is asked for (`--stage test21`), without a file of its own.
 */
export function withEnvironmentPattern(
  listed: EnvironmentDefinition[],
  pattern: EnvironmentPattern,
): EnvironmentDefinition[] {
  const environments = [...listed];
  // not enumerable: the list still looks like a plain array, e.g. in JSON and in comparisons
  Object.defineProperty(environments, PATTERN, { value: pattern });
  return environments;
}

function patternOf(environments: readonly EnvironmentDefinition[]): EnvironmentPattern | undefined {
  return (environments as WithPattern)[PATTERN];
}

/** The environment called `name`: from the list, or created from its pattern. */
export function findEnvironment(
  environments: readonly EnvironmentDefinition[],
  name: string,
): EnvironmentDefinition | undefined {
  const listed = environments.find((environment) => environment.name === name);
  const pattern = patternOf(environments);
  return listed ?? (pattern?.names.includes(name) ? pattern.create(name) : undefined);
}

/** The environments to choose from: the suggested ones of the pattern, then the listed ones. */
export function suggestedEnvironments(
  environments: readonly EnvironmentDefinition[],
): EnvironmentDefinition[] {
  const listed = new Set(environments.map((environment) => environment.name));
  const own = (patternOf(environments)?.suggested ?? []).filter((name) => !listed.has(name));
  return [...own.flatMap((name) => findEnvironment(environments, name) ?? []), ...environments];
}

/** The label of the pattern, e.g. `testxx`; undefined when the list is all there is. */
export function environmentPatternLabel(environments: readonly EnvironmentDefinition[]): string | undefined {
  return patternOf(environments)?.label;
}

/** Every name {@link findEnvironment} knows: the listed environments first, then those of the pattern. */
export function environmentNames(environments: readonly EnvironmentDefinition[]): string[] {
  return [
    ...new Set([
      ...environments.map((environment) => environment.name),
      ...(patternOf(environments)?.names ?? []),
    ]),
  ];
}

/** Every environment {@link findEnvironment} knows, e.g. to find out which one an address belongs to. */
export function everyEnvironment(environments: readonly EnvironmentDefinition[]): EnvironmentDefinition[] {
  return environmentNames(environments).map((name) => findEnvironment(environments, name)!);
}

/** The environments for a message: listed names and the pattern, e.g. `test00, test19, testxx, all`. */
export function describeEnvironments(environments: readonly EnvironmentDefinition[]): string {
  const pattern = patternOf(environments);
  return [
    ...environments.map((environment) => environment.name),
    ...(pattern ? [pattern.label] : []),
    'all',
  ].join(', ');
}
