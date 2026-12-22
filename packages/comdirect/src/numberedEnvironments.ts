import { type EnvironmentDefinition, localSettings, withEnvironmentPattern } from '@comdirect-qa/cova-core';

import { comdirectEnvironment, type ComdirectEnvironmentInput, sharedEnvironments } from './environments';
import { type Role, testCustomers } from './roles';
import { addressBook, type System } from './systems';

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

/** The two digits of the own team: its `devxx` and `testxx` are offered in Studio. */
export const TEAM_VARIABLE = 'COVA_TEAM';
/** The two digits of the developer: the own `featxx` is offered in Studio. */
export const DEVELOPER_VARIABLE = 'COVA_DEVELOPER';

function ownNumber(variable: string, value: string | undefined): string | undefined {
  if (value !== undefined && !/^\d{2}$/.test(value)) {
    throw new Error(`${variable} must be two digits, e.g. 21`);
  }
  return value;
}

function ownEnvironments(setting: (variable: string) => string | undefined): string[] {
  const team = ownNumber(TEAM_VARIABLE, setting(TEAM_VARIABLE));
  const developer = ownNumber(DEVELOPER_VARIABLE, setting(DEVELOPER_VARIABLE));
  return [...(developer ? [`feat${developer}`] : []), ...(team ? [`dev${team}`, `test${team}`] : [])];
}

export interface ComdirectEnvironmentsOptions {
  /** The system the project tests. */
  system: System;
  /** Roles of the test customers the project needs; every environment has its own customers and passwords. */
  roles: readonly Role[];
  /** Further settings, the same for all environments or different ones, e.g. `databases`. */
  settings?: (
    environment: NumberedEnvironment,
  ) => Partial<Omit<ComdirectEnvironmentInput, 'stage' | 'name' | 'baseUrl' | 'apiUrl' | 'credentials'>>;
  /** Looks up address patterns and the own numbers. Default: the settings of this computer, see `systems`. */
  setting?: (variable: string) => string | undefined;
}

/**
 * All numbered environments of a comdirect project: `test00` and `test19` are listed (`--stage all`), Studio also offers
 * those of the own team and developer (`COVA_TEAM`, `COVA_DEVELOPER`), and any other `devxx`, `featxx` or `testxx` works by its name. Address, API of the same number and the variables of the test
 * customers (`TEST21_INVESTOR_PASSWORD`) follow from the name.
 *
 * @example
 * export const environments = comdirectEnvironments({ system: 'protrader', roles: ['investor'] });
 */
export function comdirectEnvironments(options: ComdirectEnvironmentsOptions): EnvironmentDefinition[] {
  const setting = options.setting ?? localSettings();
  const address = addressBook(setting);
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
    suggested: ownEnvironments(setting),
    create,
  });
}
