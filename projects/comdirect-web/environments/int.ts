import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'int',
  baseUrl: systemUrl('comdirect-web', 'int'),
  credentials: testCustomers('int', ['customer', 'investor']),
});
