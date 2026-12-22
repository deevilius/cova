import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'test',
  name: 'test00',
  baseUrl: systemUrl('comdirect-web', 'test00'),
  apiUrl: systemUrl('comdirect-api', 'test00'),
  credentials: testCustomers('test00', ['customer', 'investor']),
});
