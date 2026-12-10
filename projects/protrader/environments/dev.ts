import { comdirectEnvironment, testCustomers } from '@comdirect-qa/tyrell-comdirect';

// TODO(work PC): replace the placeholder address – `tyrell doctor` fails until then.
export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: 'https://protrader.dev.placeholder.invalid/',
  credentials: testCustomers('dev', ['depotkunde']),
});
