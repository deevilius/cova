import { type EnvironmentDefinition, withEnvironmentPattern } from '@comdirect-qa/cova-core';

import { comdirectEnvironment, type ComdirectEnvironmentInput, sharedEnvironments } from './environments';
import { type Role, testCustomers } from './roles';
import { type AddressBook, addressBook, type System } from './systems';

const numberedStages = ['dev', 'feat', 'test'] as const;

/** An environment is a stage with two digits: `dev21`, `feat07`, `test00`. */
export interface NumberedEnvironment {
  name: string;
  stage: (typeof numberedStages)[number];
}

const numberedEnvironments: NumberedEnvironment[] = numberedStages.flatMap((stage) =>
  Array.from({ length: 100 }, (_, number) => ({
    name: `${stage}${String(number).padStart(2, '0')}`,
    stage,
  })),
);

export interface ComdirectEnvironmentsOptions {
  /** The system the project tests. */
  system: System;
  /** Roles of the test customers the project needs; every environment has its own customers and passwords. */
  roles: readonly Role[];
  /** Further settings, the same for all environments or different ones, e.g. `databases`. */
  settings?: (
    environment: NumberedEnvironment,
  ) => Partial<Omit<ComdirectEnvironmentInput, 'stage' | 'name' | 'baseUrl' | 'apiUrl' | 'credentials'>>;
  /** Where the addresses come from. Default: the address patterns of this computer, see `systems`. */
  addresses?: AddressBook;
}

/**
 * All numbered environments of a comdirect project: `test00` and `test19` are listed (Studio, `--stage all`), any other
 * `devxx`, `featxx` or `testxx` works by its name. Address, API of the same number and the variables of the test
 * customers (`TEST21_INVESTOR_PASSWORD`) follow from the name.
 *
 * @example
 * export const environments = comdirectEnvironments({ system: 'protrader', roles: ['investor'] });
 */
export function comdirectEnvironments(options: ComdirectEnvironmentsOptions): EnvironmentDefinition[] {
  const address = options.addresses ?? addressBook();
  const create = (name: string): EnvironmentDefinition => {
    const environment = numberedEnvironments.find((candidate) => candidate.name === name)!;
    return comdirectEnvironment({
      ...options.settings?.(environment),
      ...environment,
      baseUrl: address(options.system, name),
      apiUrl: address('comdirect-api', name),
      credentials: testCustomers(name, options.roles),
    });
  };
  return withEnvironmentPattern(Object.keys(sharedEnvironments).map(create), {
    names: numberedEnvironments.map(({ name }) => name),
    label: numberedStages.map((stage) => `${stage}xx`).join(', '),
    create,
  });
}
