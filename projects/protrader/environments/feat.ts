import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'feat',
  baseUrl: systemUrl('protrader', 'feat'),
  credentials: testCustomers('feat', ['investor']),
});
