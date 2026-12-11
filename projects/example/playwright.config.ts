import { defineVoightConfig } from '@comdirect-qa/voight-core';

import { environments } from './environments';

/**
 * Projects: <environment>-<browser> for web/hybrid specs, <environment>-api for API/DB specs.
 *
 *   TEST_ENV=staging npx playwright test
 *   TEST_ENV=all TEST_BROWSERS=chromium,firefox npx playwright test
 */
export default defineVoightConfig({
  environments,
  // more browsers on demand: TEST_BROWSERS=chromium,firefox,webkit,mobile-safari
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'Voight – Beispielprojekt', maxHistory: 30 },
});
