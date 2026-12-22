import { defineCovaConfig } from '@comdirect-qa/cova-core';

import { environments } from './environments';

/**
 * Demoprojekt – the reference project: SauceDemo in the browser, restful-booker as API.
 * Projects: demo-chromium for web/hybrid specs, demo-api for API specs.
 * Run with: npx cova run -p demo [--tag @smoke]
 */
export default defineCovaConfig({
  environments,
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: 'Demoprojekt', maxHistory: 30 },
});
