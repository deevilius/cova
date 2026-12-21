// Shared coverage settings of the framework packages: `npm run test:coverage` (root) or
// `npm run test:coverage -w <package>`. Reports go to packages/<name>/coverage/ (git-ignored):
// text summary in the console, HTML to browse, lcov for editors, Cobertura for Jenkins.

/**
 * @param {{ lines: number; functions: number; branches: number; statements: number }} thresholds
 *   minimum coverage in percent: one point below what the package reaches, so a small change does not fail the
 *   build but a real drop does. Raise them when coverage grows; never lower them to make a build green.
 */
export function coverage(thresholds) {
  return {
    provider: 'v8',
    include: ['src/**/*.{ts,tsx}'],
    exclude: ['src/**/*.d.ts'],
    reporter: ['text-summary', 'html', 'lcov', 'cobertura'],
    reportsDirectory: 'coverage',
    thresholds,
  };
}
