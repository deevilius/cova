import { defineVoightConfig } from '@comdirect-qa/voight-core';

import { environments } from './environments';

/**
 * Protrader
 * Projects: <environment>-<browser> for web specs, <environment>-api for API specs.
 * Run with: npx voight run --env int [--tag @smoke]
 */
export default defineVoightConfig({
  environments,
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'Protrader', maxHistory: 30 },
});
