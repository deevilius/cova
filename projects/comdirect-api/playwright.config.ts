import { defineTyrellConfig } from '@comdirect-qa/tyrell-core';

import { environments } from './environments';

/**
 * comdirect API
 * API only: one <environment>-api project per environment, no browser projects.
 * Run with: npx tyrell run --env int [--tag @smoke]
 */
export default defineTyrellConfig({
  environments,
  browsers: [],
  rootDir: __dirname,
  report: { title: 'comdirect API', maxHistory: 30 },
});
