import { defineVoightConfig } from '@comdirect-qa/voight-core';

import { environments } from './environments';

/**
 * Projects: <environment>-<browser> for web/hybrid specs, <environment>-api for API/DB specs.
 * Run with: npx voight run --env local [--browsers chromium,firefox] [--tag @smoke]
 */
export default defineVoightConfig({
  environments,
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'saucedemo', maxHistory: 30 },
});
