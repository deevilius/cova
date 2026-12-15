import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: systemUrl('protrader', 'dev'),
  credentials: testCustomers('dev', ['depotkunde']),
});
