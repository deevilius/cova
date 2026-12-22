import { describe, expect, it } from 'vitest';

import { isJiraKey, isJiraProject, jiraKeyOf } from '../src/quality/jiraKeys.js';

describe('isJiraKey, isJiraProject', () => {
  it('accept the key of a ticket and of a project', () => {
    expect(['SHOP-123', 'QA_1-7'].every(isJiraKey)).toBe(true);
    expect(
      ['shop-1', 'SHOP', 'SHOP-', '1A-2', 'SHOP-1 ', '../SHOP-1', 'SHOP-1234567890'].some(isJiraKey),
    ).toBe(false);
    expect(isJiraProject('SHOP')).toBe(true);
    expect(['shop', 'SHOP-1', ''].some(isJiraProject)).toBe(false);
  });
});

describe('jiraKeyOf', () => {
  it('reads a key or a browse link, nothing else', () => {
    expect(jiraKeyOf(' SHOP-7 ')).toBe('SHOP-7');
    expect(jiraKeyOf('https://jira.placeholder.invalid/browse/SHOP-7')).toBe('SHOP-7');
    expect(jiraKeyOf('https://jira.placeholder.invalid/browse/SHOP-7?focusedCommentId=1')).toBe('SHOP-7');
    expect(jiraKeyOf('123456')).toBeUndefined();
    expect(jiraKeyOf('https://wiki.placeholder.invalid/pages/viewpage.action?pageId=1')).toBeUndefined();
    expect(jiraKeyOf('shop-7')).toBeUndefined();
  });
});
