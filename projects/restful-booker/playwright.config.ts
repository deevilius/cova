import { defineCovaConfig } from '@comdirect-qa/cova-core';

import { environments } from './environments';

/**
 * restful-booker – the API reference project.
 * API only: one <environment>-api project per environment, no browser projects.
 * Run with: npx cova run -p restful-booker [--tag @smoke]
 */
export default defineCovaConfig({
  environments,
  browsers: [],
  rootDir: __dirname,
  report: { title: 'restful-booker', maxHistory: 30 },
});
