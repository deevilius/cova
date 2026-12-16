import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'feat',
  baseUrl: systemUrl('comdirect-api', 'feat'),
  apiUrl: systemUrl('comdirect-api', 'feat'),
  credentials: testCustomers('feat', ['admin']),
});
