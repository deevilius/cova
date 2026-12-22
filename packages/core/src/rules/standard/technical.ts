/** Words that belong into the code of a test, not into a test case: selectors, addresses, code. */
export const TECHNICAL_TERMS = [
  'data-testid',
  'data-test=',
  'css=',
  'xpath',
  'selector',
  'http://',
  'https://',
  'document.',
  'locator(',
  '</',
];

/** The first of `terms` in a text, whatever its case. */
export function technicalTerm(text: string, terms: string[]): string | undefined {
  const lower = text.toLowerCase();
  return terms.find((term) => lower.includes(term.toLowerCase()));
}
