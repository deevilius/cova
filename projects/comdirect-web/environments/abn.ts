import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'abn',
  baseUrl: systemUrl('comdirect-web', 'abn'),
  credentials: testCustomers('abn', ['customer', 'investor']),
});
