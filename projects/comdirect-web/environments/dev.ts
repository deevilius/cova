import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: systemUrl('comdirect-web', 'dev'),
  credentials: testCustomers('dev', ['customer', 'investor']),
});
