import { comdirectEnvironment, testCustomers } from '@comdirect-qa/cova-comdirect';

// TODO(work PC): replace the placeholder address – `cova doctor` fails until then.
export default comdirectEnvironment({
  stage: 'prod',
  baseUrl: 'https://comdirect-api.prod.placeholder.invalid/',
  apiUrl: 'https://comdirect-api.prod.placeholder.invalid/',
  credentials: testCustomers('prod', ['admin']),
  // production: only @prod-safe tests, never @destructive ones, databases read-only (enforced by comdirectEnvironment)
});
