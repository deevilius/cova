import { defineCovaConfig } from '@comdirect-qa/cova-core';

import { environments } from './environments';

/**
 * Protrader
 * Projects: <environment>-<browser> for web specs, <environment>-api for API specs.
 * Run with: npx cova run --stage test21 [--tag @smoke]
 */
export default defineCovaConfig({
  environments,
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'Protrader', maxHistory: 30 },
});
