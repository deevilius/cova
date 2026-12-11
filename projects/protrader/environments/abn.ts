import { comdirectEnvironment, testCustomers } from '@comdirect-qa/cova-comdirect';

// TODO(work PC): replace the placeholder address – `cova doctor` fails until then.
export default comdirectEnvironment({
  stage: 'abn',
  baseUrl: 'https://protrader.abn.placeholder.invalid/',
  credentials: testCustomers('abn', ['depotkunde']),
});
