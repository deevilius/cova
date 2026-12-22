import type { Rule } from '../model';

type NoOptions = Record<string, never>;

const specRule = (id: string, text: string, fixed?: string): Rule<unknown, NoOptions> => ({
  id,
  scope: 'spec',
  level: 'error',
  options: {},
  describe: () => text,
  ...(fixed ? { fixed } : {}),
});

/** The ESLint rules for the code of the test projects (`eslint/cova-rules`), by their ESLint name. */
export const specRules = {
  'cova/no-playwright-test-import': specRule(
    'cova/no-playwright-test-import',
    'Test functions come from @comdirect-qa/cova-core, never from @playwright/test.',
  ),
  'cova/no-wait-for-timeout': specRule(
    'cova/no-wait-for-timeout',
    'No fixed waiting times; wait for what the user sees.',
  ),
  'cova/no-xpath': specRule('cova/no-xpath', 'No XPath selectors.'),
  'cova/no-page-in-spec': specRule(
    'cova/no-page-in-spec',
    'Specs are business steps; page access lives in src/screenplay/.',
  ),
  'cova/require-test-tag': specRule(
    'cova/require-test-tag',
    'Every test has at least one known tag ("tags").',
  ),
  'cova/no-only': specRule('cova/no-only', 'No it.only or describe.only.'),
  'cova/test-case-exists': specRule(
    'cova/test-case-exists',
    "testCase('<ID>') names a case of the test library that is not obsolete.",
  ),
  'cova/no-hardcoded-credentials': specRule(
    'cova/no-hardcoded-credentials',
    'No credentials in the code.',
    'it keeps credentials out of the repository',
  ),
  'cova/no-define-environment': specRule(
    'cova/no-define-environment',
    'comdirect projects take their environments from @comdirect-qa/cova-comdirect instead of defining them.',
    'it protects the limits of the environments, e.g. of production',
  ),
};
