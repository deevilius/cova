import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { changedSincePublish, scanLibrary } from '../src/commands/library.js';
import { type CaseDraft, saveCase } from '../src/quality/saveCase.js';

let root: string;
const project = () => ({ name: 'shop', root });
const cases = () => scanLibrary(root, 'shop').cases;

const draft: CaseDraft = {
  title: 'Adds a product',
  capability: 'cart',
  kind: 'manual',
  priority: 'high',
  regression: true,
  status: 'draft',
  specs: [],
  tags: [],
  jira: ['SHOP-1'],
  preconditions: ['logged in'],
  steps: ['Add the backpack'],
  expectedResults: ['the cart shows the backpack'],
};

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-save-case-'));
  fs.mkdirSync(path.join(root, 'qa', 'library'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'qa', 'library', 'capabilities.yml'),
    'prefix: SHOP\ndomains:\n  shop:\n    capabilities:\n      cart:\n        title: Cart\n      checkout:\n        title: Checkout\n',
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('saveCase', () => {
  it('gives a new case the next id and moves a case with its capability', () => {
    expect(saveCase(project(), draft)).toEqual({
      id: 'SHOP-TC-0001',
      file: 'qa/library/shop/cart/SHOP-TC-0001.md',
    });
    expect(saveCase(project(), draft).id).toBe('SHOP-TC-0002');
    saveCase(project(), { ...draft, id: 'SHOP-TC-0001', capability: 'checkout' });
    expect(cases().map((testCase) => testCase.file)).toEqual([
      'qa/library/shop/cart/SHOP-TC-0002.md',
      'qa/library/shop/checkout/SHOP-TC-0001.md',
    ]);
  });

  it('keeps the Octane id and hash of a published case', () => {
    saveCase(project(), draft);
    const [created] = cases();
    const file = path.join(root, created!.file);
    const published = fs
      .readFileSync(file, 'utf8')
      .replace('regression: true', `regression: true\noctane: 42\noctaneHash: '${created!.hash}'`)
      .replace('status: draft', 'status: published');
    fs.writeFileSync(file, published);
    expect(cases().map(changedSincePublish)).toEqual([false]);

    saveCase(project(), { ...draft, id: created!.id, status: 'published', steps: ['Add two backpacks'] });
    expect(cases()).toMatchObject([{ octane: '42', octaneHash: created!.hash, status: 'published' }]);
    expect(cases().map(changedSincePublish)).toEqual([true]);
  });

  it.each([
    ['unknown-case', { id: 'SHOP-TC-0042' }, /not in the library/],
    ['invalid', { capability: 'nope' }, /Unknown capability/],
    ['invalid', { kind: 'robot' }, /kind must be one of/],
    ['invalid', { priority: 'urgent' }, /priority must be one of/],
    ['invalid', { status: 'published' }, /Publish to Octane/],
    ['invalid', { status: 'reviewed', steps: [] }, /need ## Steps/],
  ])('refuses a draft that is wrong and writes nothing: %s %o', (reason, fields, message) => {
    const save = () => saveCase(project(), { ...draft, ...fields });
    expect(save).toThrow(expect.objectContaining({ reason }));
    expect(save).toThrow(message);
    expect(cases()).toEqual([]);
  });

  it('refuses a project without a library', () => {
    fs.rmSync(path.join(root, 'qa'), { recursive: true });
    expect(() => saveCase(project(), draft)).toThrow(expect.objectContaining({ reason: 'no-library' }));
  });
});
