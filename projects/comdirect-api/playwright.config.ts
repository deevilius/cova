import { defineVoightConfig } from '@comdirect-qa/voight-core';

import { environments } from './environments';

/**
 * comdirect API
 * API only: one <environment>-api project per environment, no browser projects.
 * Run with: npx voight run --env int [--tag @smoke]
 */
export default defineVoightConfig({
  environments,
  browsers: [],
  rootDir: __dirname,
  report: { title: 'comdirect API', maxHistory: 30 },
});
