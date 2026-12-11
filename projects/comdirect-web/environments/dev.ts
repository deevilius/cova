import { comdirectEnvironment, testCustomers } from '@comdirect-qa/voight-comdirect';

// TODO(work PC): replace the placeholder address – `voight doctor` fails until then.
export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: 'https://comdirect-web.dev.placeholder.invalid/',
  credentials: testCustomers('dev', ['kunde', 'depotkunde']),
});
