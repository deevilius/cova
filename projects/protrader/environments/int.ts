import { comdirectEnvironment, testCustomers } from '@comdirect-qa/cova-comdirect';

// TODO(work PC): replace the placeholder address – `cova doctor` fails until then.
export default comdirectEnvironment({
  stage: 'int',
  baseUrl: 'https://protrader.int.placeholder.invalid/',
  credentials: testCustomers('int', ['depotkunde']),
});
