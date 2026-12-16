import { comdirectEnvironment, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'test',
  name: 'test00',
  baseUrl: 'https://www-00.test.comdirect.de',
  apiUrl: 'https://api-00.test.comdirect.de',
  credentials: testCustomers('test00', ['customer', 'investor']),
});
