/**
 * The rules of COVA as modules: what a test case looks like, and the checks for test cases, Gherkin, test plans,
 * exploration reports and specs. `cova.rules.ts` configures them (docs/guide/rules.md). Without dependencies on
 * Playwright or Serenity/JS, so ESLint and `cova` load it fast.
 */
export * from './model';
export * from './define';
export * from './gherkin';
export * from './testCase';
export { type StandardRuleId, standardRules, standardTags } from './standard';
