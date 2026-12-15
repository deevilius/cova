import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'abn',
  baseUrl: systemUrl('comdirect-api', 'abn'),
  apiUrl: systemUrl('comdirect-api', 'abn'),
  credentials: testCustomers('abn', ['admin']),
});
