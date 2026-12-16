import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'test',
  baseUrl: systemUrl('comdirect-web', 'test'),
  credentials: testCustomers('test', ['customer', 'investor']),
});
