import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'test',
  baseUrl: systemUrl('comdirect-api', 'test'),
  apiUrl: systemUrl('comdirect-api', 'test'),
  credentials: testCustomers('test', ['admin']),
});
