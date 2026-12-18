/**
 * COVA rules for ESLint: enforce the conventions of the test projects under projects/** mechanically –
 * in the editor, in the Jenkins run and as feedback for AI agents on `npm run lint`.
 */
import noDefineEnvironment from './rules/no-define-environment.mjs';
import noHardcodedCredentials from './rules/no-hardcoded-credentials.mjs';
import noOnly from './rules/no-only.mjs';
import noPageInSpec from './rules/no-page-in-spec.mjs';
import noPlaywrightTestImport from './rules/no-playwright-test-import.mjs';
import noWaitForTimeout from './rules/no-wait-for-timeout.mjs';
import noXPath from './rules/no-xpath.mjs';
import requireTestTag from './rules/require-test-tag.mjs';
import testCaseExists from './rules/test-case-exists.mjs';

const plugin = {
  meta: { name: 'cova', version: '0.0.0' },
  rules: {
    'no-playwright-test-import': noPlaywrightTestImport,
    'no-wait-for-timeout': noWaitForTimeout,
    'no-xpath': noXPath,
    'no-page-in-spec': noPageInSpec,
    'require-test-tag': requireTestTag,
    'no-hardcoded-credentials': noHardcodedCredentials,
    'no-only': noOnly,
    'no-define-environment': noDefineEnvironment,
    'test-case-exists': testCaseExists,
  },
  configs: {},
};

plugin.configs.recommended = {
  plugins: { cova: plugin },
  rules: Object.fromEntries(Object.keys(plugin.rules).map((name) => [`cova/${name}`, 'error'])),
};

export default plugin;
