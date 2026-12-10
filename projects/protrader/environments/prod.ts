import { comdirectEnvironment, testCustomers } from '@comdirect-qa/tyrell-comdirect';

// TODO(work PC): replace the placeholder address – `tyrell doctor` fails until then.
export default comdirectEnvironment({
  stage: 'prod',
  baseUrl: 'https://protrader.prod.placeholder.invalid/',
  credentials: testCustomers('prod', ['depotkunde']),
  // production: only @prod-safe tests, never @destructive ones, databases read-only (enforced by comdirectEnvironment)
});
