import { comdirectEnvironment, testCustomers } from '@comdirect-qa/cova-comdirect';

// TODO(work PC): replace the placeholder address – `cova doctor` fails until then.
export default comdirectEnvironment({
  stage: 'abn',
  baseUrl: 'https://comdirect-api.abn.placeholder.invalid/',
  apiUrl: 'https://comdirect-api.abn.placeholder.invalid/',
  credentials: testCustomers('abn', ['admin']),
});
