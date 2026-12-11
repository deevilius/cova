import { defineCovaConfig } from '@comdirect-qa/cova-core';

import { environments } from './environments';

/**
 * Projects: <environment>-<browser> for web/hybrid specs, <environment>-api for API/DB specs.
 *
 *   TEST_ENV=staging npx playwright test
 *   TEST_ENV=all TEST_BROWSERS=chromium,firefox npx playwright test
 */
export default defineCovaConfig({
  environments,
  // more browsers on demand: TEST_BROWSERS=chromium,firefox,webkit,mobile-safari
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'COVA – Beispielprojekt', maxHistory: 30 },
});
