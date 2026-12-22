import { defineRules } from '@comdirect-qa/cova-core/rules';

/**
 * The rules for test cases, Gherkin, test plans and specs of all projects, on top of the standard of COVA. A project
 * goes further or differs in its own projects/<name>/cova.rules.ts.
 *
 * What applies:  npx cova qa rules -p <project>
 * How it works:  docs/guide/rules.md
 */
export default defineRules({
  // The standard as it is. For example:
  // rules: {
  //   'gherkin/given-when-then': 'error',
  //   'gherkin/max-steps': ['error', { max: 8 }],
  //   'case/title-length': 'warning',
  // },
});
