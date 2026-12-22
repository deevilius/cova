import { defineRules } from '@comdirect-qa/cova-core/rules';

import { titleWithoutTechnique } from './rules/titleWithoutTechnique';

/** Reference for the rules of a project (docs/guide/rules.md): stricter Gherkin and one rule of its own. */
export default defineRules({
  customRules: [titleWithoutTechnique],
  rules: {
    'gherkin/syntax': 'error',
    'gherkin/given-when-then': 'error',
    'gherkin/max-steps': ['warning', { max: 8 }],
  },
});
