import { comdirectEnvironment, testCustomers } from '@comdirect-qa/voight-comdirect';

// TODO(work PC): replace the placeholder address – `voight doctor` fails until then.
export default comdirectEnvironment({
  stage: 'int',
  baseUrl: 'https://comdirect-web.int.placeholder.invalid/',
  credentials: testCustomers('int', ['kunde', 'depotkunde']),
});
