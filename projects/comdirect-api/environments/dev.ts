import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: systemUrl('comdirect-api', 'dev'),
  apiUrl: systemUrl('comdirect-api', 'dev'),
  credentials: testCustomers('dev', ['admin']),
});
