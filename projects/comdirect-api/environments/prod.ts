import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'prod',
  baseUrl: systemUrl('comdirect-api', 'prod'),
  apiUrl: systemUrl('comdirect-api', 'prod'),
  credentials: testCustomers('prod', ['admin']),
  // production: only @prod-safe tests, never @destructive ones, databases read-only (enforced by comdirectEnvironment)
});
