import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'feat',
  baseUrl: systemUrl('comdirect-web', 'feat'),
  credentials: testCustomers('feat', ['customer', 'investor']),
});
