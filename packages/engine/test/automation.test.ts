import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { LibraryCase } from '../src/commands/library.js';
import {
  DEFAULT_AUTOMATION_CRITERIA,
  loadAutomationCriteria,
  pageIdOf,
  reviewClarified,
  screenplayCapabilities,
  suggestAutomation,
} from '../src/quality/automation.js';

const base: LibraryCase = {
  id: 'SHOP-TC-0001',
  title: 'A customer can pay by invoice',
  domain: 'shop',
  capability: 'checkout',
  kind: 'manual',
  priority: 'high',
  regression: true,
  status: 'reviewed',
  specs: [],
  tags: ['@regression'],
  jira: ['SHOP-1'],
  preconditions: ['logged in'],
  steps: ['Order the backpack', 'Choose invoice'],
  expectedResults: ['the order is confirmed'],
  file: 'qa/library/checkout/SHOP-TC-0001.md',
  hash: 'h',
};

const context = { screenplay: new Set(['checkout']), clarified: true };

let root: string;
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-automation-'));
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('suggestAutomation', () => {
  it('adds the points of every criterion and names them', () => {
    expect(suggestAutomation(base, context)).toEqual({
      id: 'SHOP-TC-0001',
      score: 9,
      reasons: [
        'regression +3',
        'priority high +2',
        'Screenplay blocks for checkout +2',
        'runs in every acceptance +1',
        'requirement without open questions +1',
      ],
      suggested: true,
    });
    const low = suggestAutomation(
      { ...base, regression: false, priority: 'low', tags: [] },
      { screenplay: new Set(), clarified: false },
    );
    expect(low).toMatchObject({ score: 0, reasons: [], suggested: false });
    expect(low.excluded).toBeUndefined();
  });

  it('keeps cases manual that a rule excludes, whatever their score', () => {
    const excluded = (
      testCase: Partial<LibraryCase>,
      extra: Partial<typeof context> & { ticketType?: string } = {},
    ) => suggestAutomation({ ...base, ...testCase }, { ...context, ...extra });
    expect(excluded({ specs: [{ file: 'spec/web/checkout.spec.ts' }] })).toMatchObject({
      excluded: 'already automated',
      suggested: false,
    });
    expect(excluded({ regression: false }, { ticketType: 'Bug' }).excluded).toBe('only confirms a bug fix');
    expect(excluded({}, { ticketType: 'Bug' }).excluded).toBeUndefined(); // a regression case stays
    expect(excluded({ steps: ['Enter the code from the SMS'] }).excluded).toBe(
      'needs something outside the browser ("SMS")',
    );
    expect(excluded({ preconditions: ['a second person approves'] }).excluded).toContain('second person');
    expect(excluded({ title: 'The page layout is clear' }).excluded).toBe(
      'a judgement, not a check ("layout")',
    );
    expect(excluded({ steps: ['Check the readability'] }).excluded).toContain('readab');
    // TANs are mocked, so they do not keep a case manual
    expect(excluded({ steps: ['Confirm with the TAN'] }).excluded).toBeUndefined();
    // short words only as whole words, long ones at a word start
    expect(excluded({ steps: ['An email and a mailbox'] }).excluded).toBeUndefined();
  });

  it('follows the threshold of the criteria', () => {
    expect(
      suggestAutomation(base, context, { ...DEFAULT_AUTOMATION_CRITERIA, threshold: 10 }).suggested,
    ).toBe(false);
  });
});

describe('criteria file and context', () => {
  it('reads weights, threshold and words from the front matter, the rest from the defaults', () => {
    expect(loadAutomationCriteria(root)).toEqual(DEFAULT_AUTOMATION_CRITERIA);
    fs.mkdirSync(path.join(root, 'requirements'));
    fs.writeFileSync(
      path.join(root, 'requirements', 'automation-criteria.md'),
      '---\nthreshold: 4\nregression: 5\njudgement: [colour]\n---\n# Criteria\n',
    );
    expect(loadAutomationCriteria(root)).toEqual({
      ...DEFAULT_AUTOMATION_CRITERIA,
      threshold: 4,
      regression: 5,
      judgement: ['colour'],
    });
    fs.writeFileSync(path.join(root, 'requirements', 'automation-criteria.md'), '# no front matter\n');
    expect(loadAutomationCriteria(root)).toEqual(DEFAULT_AUTOMATION_CRITERIA);
  });

  it('reads the criteria file of the repository', () => {
    const criteria = loadAutomationCriteria(path.resolve(__dirname, '..', '..', '..'));
    expect(criteria.threshold).toBe(5);
    expect(criteria.outsideBrowser).not.toContain('TAN');
  });

  it('finds Screenplay capabilities and clarified reviews', () => {
    expect(screenplayCapabilities(root)).toEqual(new Set());
    fs.mkdirSync(path.join(root, 'src', 'screenplay', 'shop', 'cart'), { recursive: true });
    fs.writeFileSync(path.join(root, 'src', 'screenplay', 'index.ts'), '');
    expect(screenplayCapabilities(root)).toEqual(new Set(['cart']));

    const drafts = path.join(root, 'target', 'requirements-review');
    expect(reviewClarified(root, ['SHOP-1', '42'])).toBe(false);
    fs.mkdirSync(drafts, { recursive: true });
    fs.writeFileSync(path.join(drafts, '42.md'), '### Questions\n\nNo questions.\n');
    expect(reviewClarified(root, ['SHOP-1', '42'])).toBe(true);
    fs.writeFileSync(path.join(drafts, 'SHOP-1.md'), '1. **T2** – how fast?');
    expect(reviewClarified(root, ['SHOP-1', '42'])).toBe(false);

    expect(pageIdOf('https://wiki.placeholder.invalid/pages/viewpage.action?pageId=42')).toBe('42');
    expect(pageIdOf('https://wiki.placeholder.invalid/display/SHOP/Page')).toBeUndefined();
  });
});
