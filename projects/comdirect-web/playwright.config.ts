import { defineVoightConfig } from '@comdirect-qa/voight-core';

import { environments } from './environments';

/**
 * comdirect Webseite
 * Projects: <environment>-<browser> for web specs, <environment>-api for API specs.
 * Run with: npx voight run --env int [--tag @smoke]
 */
export default defineVoightConfig({
  environments,
  browsers: ['chromium', 'firefox', 'webkit'],
  rootDir: __dirname,
  report: { title: 'comdirect Webseite', maxHistory: 30 },
});
