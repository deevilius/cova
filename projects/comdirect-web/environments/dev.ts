import { comdirectEnvironment, testCustomers } from '@comdirect-qa/tyrell-comdirect';

// TODO(work PC): replace the placeholder address – `tyrell doctor` fails until then.
export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: 'https://comdirect-web.dev.placeholder.invalid/',
  credentials: testCustomers('dev', ['kunde', 'depotkunde']),
});
