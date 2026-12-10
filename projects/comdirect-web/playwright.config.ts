import { defineTyrellConfig } from '@comdirect-qa/tyrell-core';

import { environments } from './environments';

/**
 * comdirect Webseite
 * Projects: <environment>-<browser> for web specs, <environment>-api for API specs.
 * Run with: npx tyrell run --env int [--tag @smoke]
 */
export default defineTyrellConfig({
  environments,
  browsers: ['chromium', 'firefox', 'webkit'],
  rootDir: __dirname,
  report: { title: 'comdirect Webseite', maxHistory: 30 },
});
