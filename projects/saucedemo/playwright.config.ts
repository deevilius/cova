import { defineCovaConfig } from '@comdirect-qa/cova-core';

import { environments } from './environments';

/**
 * Projects: <environment>-<browser> for web/hybrid specs, <environment>-api for API/DB specs.
 * Run with: npx cova run --stage local [--browsers chromium,firefox] [--tag @smoke]
 */
export default defineCovaConfig({
  environments,
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'saucedemo', maxHistory: 30 },
});
