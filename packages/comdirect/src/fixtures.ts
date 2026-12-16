import {
  ManageCleanup,
  QueryOracleDatabase,
  test as covaTest,
  UseEnvironment,
} from '@comdirect-qa/cova-core';

import {
  ActAsCustomer,
  comdirectCustomerProcedures,
  type CustomerProcedures,
  type CustomerSource,
  customerSourceFor,
  ManageTestCustomers,
  NoDatabaseAccess,
  type Personas,
  ProvideCustomer,
  TestDataManager,
} from './customers';
import { Tags } from './tags';

export interface ComdirectTestOptions {
  /**
   * The personas of the test: actor name → customer criteria. Set per project in playwright.config.ts
   * (`use: { personas }`) or per file / describe block with `test.use({ personas })`.
   */
  personas: Personas;
}

export interface ComdirectWorkerOptions {
  /** How customers are found, created and reserved. `undefined` → always the fixed customers. */
  customerProcedures: CustomerProcedures | undefined;
}

export interface ComdirectWorkerFixtures {
  /** Source of test customers for the environment under test. */
  customerSource: CustomerSource;
}

/**
 * COVA's Playwright Test API for comdirect projects. On top of `@comdirect-qa/cova-core` there are three kinds of
 * actors:
 *
 * | Actor | Abilities |
 * | --- | --- |
 * | persona (customer, e.g. `Paul`) | environment, **its own test customer**, clean-up – **no database** |
 * | special actor `TestDataManager` | environment, **database**, hands out test customers, clean-up – **no customer** |
 * | any other actor | environment, clean-up |
 *
 * Personas used in a test tagged `@destructive` get their customer exclusively.
 */
export const test = covaTest.extend<ComdirectTestOptions, ComdirectWorkerOptions & ComdirectWorkerFixtures>({
  personas: [{}, { option: true }],

  customerProcedures: [comdirectCustomerProcedures, { option: true, scope: 'worker' }],

  customerSource: [
    async ({ env, customerProcedures }, use) => {
      await use(customerSourceFor(env, customerProcedures));
    },
    { scope: 'worker' },
  ],

  extraAbilities: async ({ env, oraclePools, personas, customerSource, actorCalled }, use, testInfo) => {
    const exclusive = testInfo.tags.includes(Tags.destructive);
    const personaCalled = (name: string) => {
      if (!(name in personas)) {
        throw new Error(
          `${name} is no persona – declare it with definePersonas() in src/screenplay/personas.ts`,
        );
      }
      return ActAsCustomer.as(actorCalled(name));
    };

    await use((name: string) => {
      if (name === TestDataManager) {
        return [
          UseEnvironment.of(env),
          QueryOracleDatabase.sharing(oraclePools),
          ManageTestCustomers.using(customerSource, personaCalled),
          ManageCleanup.withNoSteps(),
        ];
      }
      const criteria = personas[name];
      if (criteria) {
        return [
          UseEnvironment.of(env),
          new ActAsCustomer(name, criteria, exclusive, (persona) =>
            actorCalled(TestDataManager).attemptsTo(ProvideCustomer.for(persona)),
          ),
          NoDatabaseAccess.for(name, true),
          ManageCleanup.withNoSteps(),
        ];
      }
      return [UseEnvironment.of(env), NoDatabaseAccess.for(name, false), ManageCleanup.withNoSteps()];
    });
  },
});

/** Alias of {@link test}, for a Mocha/Jasmine-like style. */
export const it = test;
export const describe = test.describe;
export const beforeAll = test.beforeAll;
export const beforeEach = test.beforeEach;
export const afterEach = test.afterEach;
export const afterAll = test.afterAll;
export const expect = test.expect;

/**
 * The comdirect test API with the personas of a project, for `src/test.ts`:
 *
 * @example
 * // projects/protrader/src/test.ts
 * export const { test, it, describe } = withPersonas(personas);
 */
export function withPersonas(personas: Personas) {
  const withThem = test.extend({
    personas: async ({}, use) => {
      await use(personas);
    },
  });
  return { test: withThem, it: withThem, describe: withThem.describe };
}
