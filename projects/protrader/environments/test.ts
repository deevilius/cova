import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'test',
  baseUrl: systemUrl('protrader', 'test'),
  credentials: testCustomers('test', ['investor']),
});
