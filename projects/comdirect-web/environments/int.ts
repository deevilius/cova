import { comdirectEnvironment, testCustomers } from '@comdirect-qa/tyrell-comdirect';

// TODO(work PC): replace the placeholder address – `tyrell doctor` fails until then.
export default comdirectEnvironment({
  stage: 'int',
  baseUrl: 'https://comdirect-web.int.placeholder.invalid/',
  credentials: testCustomers('int', ['kunde', 'depotkunde']),
});
