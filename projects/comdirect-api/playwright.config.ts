import { defineCovaConfig } from '@comdirect-qa/cova-core';

import { environments } from './environments';

/**
 * comdirect API
 * API only: one <environment>-api project per environment, no browser projects.
 * Run with: npx cova run --stage test21 [--tag @smoke]
 */
export default defineCovaConfig({
  environments,
  browsers: [],
  rootDir: __dirname,
  report: { title: 'comdirect API', maxHistory: 30 },
});
