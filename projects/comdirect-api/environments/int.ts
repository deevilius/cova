import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'int',
  baseUrl: systemUrl('comdirect-api', 'int'),
  apiUrl: systemUrl('comdirect-api', 'int'),
  credentials: testCustomers('int', ['admin']),
});
