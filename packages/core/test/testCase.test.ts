import { describe, expect, it } from 'vitest';

import { TEST_CASE_ANNOTATION, testCase, testCaseIdsOf } from '../src';

describe('testCase', () => {
  it('returns a Playwright annotation with the id as description', () => {
    expect(testCase('SAUCE-TC-0042')).toEqual({ type: TEST_CASE_ANNOTATION, description: 'SAUCE-TC-0042' });
    expect(testCase('B2-TC-12345').description).toBe('B2-TC-12345');
  });

  it.each(['sauce-tc-0001', 'SAUCE-0001', 'SAUCE-TC-1', 'SAUCE-TC-0001 ', ''])('rejects "%s"', (id) => {
    expect(() => testCase(id)).toThrow(/looks like SAUCE-TC-0042/);
  });
});

describe('testCaseIdsOf', () => {
  it('picks the test case annotations once each, in their order', () => {
    expect(
      testCaseIdsOf([
        { type: 'test-case', description: 'A-TC-0002' },
        { type: 'issue', description: 'JIRA-1' },
        { type: 'test-case', description: 'A-TC-0001' },
        { type: 'test-case', description: 'A-TC-0002' },
        { type: 'test-case' },
      ]),
    ).toEqual(['A-TC-0002', 'A-TC-0001']);
    expect(testCaseIdsOf([])).toEqual([]);
  });
});
