import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { isProtectedPath } from '../src/ai/guardrails.js';
import { parseTestCase, renderTestCase, scanLibrary, testCaseHash } from '../src/commands/library.js';
import { checkQa } from '../src/commands/qa.js';
import { renderRules, rulesInfo } from '../src/commands/rules.js';
import { loadAutomationCriteria } from '../src/quality/automation.js';
import { octaneDescription } from '../src/quality/octane.js';
import { saveCase } from '../src/quality/saveCase.js';
import { forgetRules, loadRules } from '../src/rules.js';

// cova.rules.ts of a workspace and of a project in it, from the file to what `cova qa check` and Studio do with it.

let root: string;
let shop: string;
const write = (file: string, content: string) => {
  const absolute = path.join(root, file);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, content);
  forgetRules();
};
const rules = (content: string) =>
  `import { caseRule, defineRules } from '@comdirect-qa/cova-core/rules';\nexport default defineRules(${content});\n`;
const draft = {
  title: 'A customer can add a product',
  capability: 'cart',
  kind: 'manual',
  priority: 'high',
  regression: true,
  status: 'reviewed',
  specs: [],
  tags: [],
  jira: [],
  preconditions: [],
  steps: ['Add it', 'Open the cart'],
  expectedResults: ['it is there'],
};
const save = (extra: Record<string, unknown> = {}) =>
  saveCase({ name: 'shop', root: shop }, { ...draft, ...extra });
const problems = () => scanLibrary(shop, 'shop').problems.map(({ level, rule }) => `${level} ${rule}`);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-rules-'));
  shop = path.join(root, 'projects', 'shop');
  write('package.json', JSON.stringify({ workspaces: ['projects/*'] }));
  write('projects/shop/playwright.config.ts', '');
  write(
    'projects/shop/qa/library/capabilities.yml',
    'prefix: SHOP\ndomains:\n  shop:\n    title: Shop\n    capabilities:\n      cart:\n        title: Cart\n',
  );
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('cova.rules.ts', () => {
  it('applies the shared file and lets the project change it', () => {
    save();
    expect(problems()).toEqual([]);
    write('cova.rules.ts', rules(`{ rules: { 'case/max-steps': ['error', { max: 1 }] } }`));
    expect(problems()).toEqual(['error case/max-steps']);
    write('projects/shop/cova.rules.ts', rules(`{ rules: { 'case/max-steps': 'warning' } }`));
    expect(problems()).toEqual(['warning case/max-steps']);
    expect(loadRules(shop).sources).toEqual(['cova.rules.ts', 'projects/shop/cova.rules.ts']);
  });

  it('runs a rule of the project from a file of its own', () => {
    write(
      'projects/shop/rules/noAdd.ts',
      `import { caseRule } from '@comdirect-qa/cova-core/rules';
       export const noAdd = caseRule({ id: 'shop/no-add', describe: 'No "add".',
         check: ({ title }) => (title.includes('add') ? 'says add' : undefined) });`,
    );
    write(
      'projects/shop/cova.rules.ts',
      `import { defineRules } from '@comdirect-qa/cova-core/rules';
       import { noAdd } from './rules/noAdd';
       export default defineRules({ customRules: [noAdd] });`,
    );
    expect(() => save()).toThrow('says add');
    save({ title: 'A customer can buy' });
    expect(problems()).toEqual([]);
  });

  it('says which file is broken', () => {
    write('projects/shop/cova.rules.ts', rules(`{ rules: { 'case/nothing': 'error' } }`));
    expect(() => scanLibrary(shop, 'shop')).toThrow(
      'projects/shop/cova.rules.ts: rules: there is no rule "case/nothing"',
    );
    write('projects/shop/cova.rules.ts', 'export default {');
    expect(() => scanLibrary(shop, 'shop')).toThrow(/^projects\/shop\/cova\.rules\.ts could not be loaded/);
  });

  it('writes, reads and publishes the fields and sections of the project', () => {
    write(
      'cova.rules.ts',
      rules(`{ testCase: {
        fields: { requirement: { required: true, list: true, pattern: /^FA-\\d+$/ }, risk: { values: ['A', 'B'] } },
        sections: { steps: { heading: 'Schritte' }, cleanup: { heading: 'Clean-up' } } } }`),
    );
    expect(() => save()).toThrow('front matter: requirement is missing');
    const { id, file } = save({
      fields: { requirement: ['FA-1'], risk: '' },
      sections: { cleanup: ['log out'] },
    });
    const text = fs.readFileSync(path.join(shop, file), 'utf8');
    expect(text).toContain('requirement: [FA-1]\nstatus: reviewed');
    expect(text).not.toContain('risk');
    expect(text).toContain('## Schritte\n\n1. Add it');
    expect(text).toContain('## Clean-up\n\n- log out');

    // a save that does not know the additions keeps them
    save({ id, title: 'Changed' });
    const { cases, definition } = scanLibrary(shop, 'shop');
    expect(cases[0]).toMatchObject({
      title: 'Changed',
      fields: { requirement: ['FA-1'] },
      sections: { cleanup: ['log out'] },
    });
    expect(octaneDescription('shop', cases[0]!, definition)).toContain('Clean-up:\n- log out');
    expect(testCaseHash({ ...cases[0]!, sections: {} })).not.toBe(testCaseHash(cases[0]!));

    // the former heading stays readable
    const old = text.replace('## Schritte', '## Steps');
    const { testCase } = parseTestCase(old, loadRules(shop));
    expect(testCase!.steps).toHaveLength(2);
    expect(renderTestCase(testCase!, definition)).toBe(text);
  });

  it('checks Gherkin at the level of the project', () => {
    save({ gherkin: 'Scenario: a\nGiven b\nThen c' });
    expect(problems()).toEqual(['warning gherkin/given-when-then']);
    write('cova.rules.ts', rules(`{ rules: { 'gherkin/given-when-then': 'error' } }`));
    expect(() => save({ gherkin: 'Scenario: a\nGiven b\nThen c' })).toThrow('has no When step');
  });

  it('changes the limits of plans, evidence and page snapshots', () => {
    write(
      'projects/shop/qa/features/cart/plan.md',
      '---\ntype: test-plan\nid: shop/cart\nstatus: draft\n---\n# Cart\n',
    );
    write('projects/shop/qa/features/cart/assets/a.png', 'x'.repeat(3000));
    write('projects/shop/qa/pages/local/cart.yml', '# captured: 2026-12-01\n- text\n');
    const found = () =>
      checkQa(shop, 'shop', { now: new Date('2026-12-22') })
        .filter(({ rule }) => rule)
        .map(({ rule }) => rule);
    expect(found()).toEqual(['plan/required-fields', 'plan/required-fields']);
    write(
      'cova.rules.ts',
      rules(`{ rules: { 'plan/required-fields': ['error', { fields: ['status'] }],
        'artefact/evidence-size': ['error', { maxKb: 1 }], 'artefact/page-age': ['warning', { maxDays: 7 }] } }`),
    );
    expect(found()).toEqual(['artefact/evidence-size', 'artefact/page-age']);
    write('cova.rules.ts', rules(`{ rules: { 'plan/required-fields': 'off' } }`));
    expect(found()).toEqual([]);
  });

  it('overrides the automation criteria per project', () => {
    write('requirements/automation-criteria.md', '---\nthreshold: 4\nregression: 1\n---\n');
    write('projects/shop/cova.rules.ts', rules('{ automation: { threshold: 9 } }'));
    expect(loadAutomationCriteria(root, shop)).toMatchObject({ threshold: 9, regression: 1 });
    expect(loadAutomationCriteria(root)).toMatchObject({ threshold: 4, regression: 1 });
  });

  it('lists the rules that apply', () => {
    write(
      'cova.rules.ts',
      rules(`{ rules: { 'case/max-steps': 'error' }, testCase: { kinds: ['manual'] } }`),
    );
    const info = rulesInfo({ name: 'shop', root: shop });
    expect(info.rules.find(({ id }) => id === 'case/max-steps')).toEqual({
      id: 'case/max-steps',
      level: 'error',
      text: 'A case has at most 15 steps; a longer one is split.',
      options: { max: 15 },
      source: 'cova.rules.ts',
    });
    const text = renderRules(info);
    expect(text).toContain('Rules of shop – cova.rules.ts');
    expect(text).toContain('No credentials in the code. (fixed)');
    expect(text).toContain('kind is one of manual.');
  });

  it('is closed to the AI agents, like every file that limits them', () => {
    for (const file of ['cova.rules.ts', 'projects/shop/cova.rules.ts', 'projects/shop/rules/noAdd.ts']) {
      expect(isProtectedPath(file)).toBe(true);
    }
  });
});
