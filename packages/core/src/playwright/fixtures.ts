import { test as serenityTest } from '@serenity-js/playwright-test';

import type { EnvironmentDefinition } from '../config/schema';
import { type ResolvedEnvironment, resolveEnvironment } from '../config/resolveEnvironment';
import { tagRestriction } from '../config/tags';
import { ManageCleanup } from '../data/ManageCleanup';
import { UseEnvironment } from '../screenplay/abilities/UseEnvironment';
import { OraclePools } from '../screenplay/database/oracle/OraclePools';
import { QueryOracleDatabase } from '../screenplay/database/oracle/QueryOracleDatabase';

export interface TyrellWorkerOptions {
  /** The environment definition of the current Playwright project. Set by `defineTyrellConfig`. */
  environment: EnvironmentDefinition;
}

export interface TyrellWorkerFixtures {
  /** The environment under test, with secrets resolved lazily. */
  env: ResolvedEnvironment;
  /** Oracle connection pools shared by all tests of a worker. */
  oraclePools: OraclePools;
}

/**
 * Tyrell's Playwright Test API: Serenity/JS fixtures plus
 * - `env` – the environment under test,
 * - actors who can browse the web, call the API of the environment (`apiUrl`),
 *   query Oracle databases, know the environment and clean up after themselves.
 */
export interface TyrellTestFixtures {
  /** Skips tests that the environment's `onlyTags` / `excludeTags` don't allow – even with `--grep`. */
  tagGuard: void;
}

export const test = serenityTest.extend<TyrellTestFixtures, TyrellWorkerOptions & TyrellWorkerFixtures>({
  environment: [undefined as unknown as EnvironmentDefinition, { option: true, scope: 'worker' }],

  env: [
    async ({ environment }, use) => {
      if (!environment) {
        throw new Error(
          'No Tyrell environment configured for this project. Use defineTyrellConfig() in playwright.config.ts.',
        );
      }
      await use(resolveEnvironment(environment));
    },
    { scope: 'worker' },
  ],

  oraclePools: [
    async ({ env }, use) => {
      const pools = new OraclePools(env.databases);
      await use(pools);
      await pools.close();
    },
    { scope: 'worker' },
  ],

  tagGuard: [
    async ({ env }, use, testInfo) => {
      const restriction = tagRestriction(testInfo.tags, env);
      testInfo.skip(restriction !== undefined, restriction);
      await use();
    },
    { auto: true },
  ],

  // headers of the environment are sent by both the browser and the API client
  extraHTTPHeaders: async ({ env, extraHTTPHeaders }, use) => {
    await use({ ...extraHTTPHeaders, ...env.headers });
  },

  // API calls go to the apiUrl of the environment (not the baseUrl of the web app)
  axios: async ({ env, extraHTTPHeaders }, use) => {
    await use({ baseURL: env.apiBaseUrl, headers: extraHTTPHeaders });
  },

  extraAbilities: async ({ env, oraclePools }, use) => {
    await use(() => [
      UseEnvironment.of(env),
      QueryOracleDatabase.sharing(oraclePools),
      ManageCleanup.withNoSteps(),
    ]);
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
