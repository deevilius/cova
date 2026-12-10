import { comdirectEnvironment, testCustomers } from '@comdirect-qa/tyrell-comdirect';

// TODO(work PC): replace the placeholder address – `tyrell doctor` fails until then.
export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: 'https://comdirect-api.dev.placeholder.invalid/',
  apiUrl: 'https://comdirect-api.dev.placeholder.invalid/',
  credentials: testCustomers('dev', ['admin']),
});
