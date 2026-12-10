import { comdirectEnvironment, testCustomers } from '@comdirect-qa/tyrell-comdirect';

// TODO(work PC): replace the placeholder address – `tyrell doctor` fails until then.
export default comdirectEnvironment({
  stage: 'abn',
  baseUrl: 'https://comdirect-web.abn.placeholder.invalid/',
  credentials: testCustomers('abn', ['kunde', 'depotkunde']),
});
