import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'int',
  baseUrl: systemUrl('protrader', 'int'),
  credentials: testCustomers('int', ['depotkunde']),
});
