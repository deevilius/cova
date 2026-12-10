import { defineTyrellConfig } from '@comdirect-qa/tyrell-core';

import { environments } from './environments';

/**
 * Protrader
 * Projects: <environment>-<browser> for web specs, <environment>-api for API specs.
 * Run with: npx tyrell run --env int [--tag @smoke]
 */
export default defineTyrellConfig({
  environments,
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'Protrader', maxHistory: 30 },
});
