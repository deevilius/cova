import { comdirectEnvironment, testCustomers } from '@comdirect-qa/cova-comdirect';

// TODO(work PC): replace the placeholder address – `cova doctor` fails until then.
export default comdirectEnvironment({
  stage: 'dev',
  baseUrl: 'https://comdirect-web.dev.placeholder.invalid/',
  credentials: testCustomers('dev', ['kunde', 'depotkunde']),
});
