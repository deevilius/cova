import { defineCovaConfig } from '@comdirect-qa/cova-core';

import { environments } from './environments';

/**
 * comdirect Webseite
 * Projects: <environment>-<browser> for web specs, <environment>-api for API specs.
 * Run with: npx cova run --stage test21 [--tag @smoke]
 */
export default defineCovaConfig({
  environments,
  browsers: ['chromium', 'firefox', 'webkit'],
  rootDir: __dirname,
  report: { title: 'comdirect Webseite', maxHistory: 30 },
});
