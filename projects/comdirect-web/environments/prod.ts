import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'prod',
  baseUrl: systemUrl('comdirect-web', 'prod'),
  credentials: testCustomers('prod', ['customer', 'investor']),
  // production: only @prod-safe tests, never @destructive ones, databases read-only (enforced by comdirectEnvironment)
});
