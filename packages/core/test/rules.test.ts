import { describe, expect, it } from 'vitest';

import {
  type CaseSubject,
  caseRule,
  checkDefinition,
  defineRules,
  describeDefinition,
  describeRules,
  gherkinRule,
  parseGherkin,
  planRule,
  resolveRules,
  type RuleSet,
  runRules,
  standardTags,
} from '../src/rules';

const testCase = (fields: Partial<CaseSubject> = {}): CaseSubject => ({
  id: 'SHOP-TC-0001',
  title: 'A customer can order',
  capability: 'checkout',
  kind: 'manual',
  priority: 'high',
  regression: true,
  status: 'reviewed',
  specs: [],
  tags: [],
  jira: [],
  preconditions: [],
  steps: ['Order'],
  expectedResults: ['Thanks'],
  ...fields,
});

const resolve = (...sets: RuleSet[]) =>
  resolveRules(sets.map((rules, index) => ({ source: `file${index + 1}`, rules })));
const failure = (...sets: unknown[]) => {
  try {
    resolve(...(sets as RuleSet[]));
  } catch (error) {
    return (error as Error).message;
  }
  return undefined;
};
const gherkin = (text: string, rules = resolve()) =>
  runRules(rules, 'gherkin', parseGherkin(text, testCase())).map(
    ({ rule, message }) => `${rule}: ${message}`,
  );

describe('resolveRules', () => {
  it('puts the project on top of the shared file on top of the standard', () => {
    const { rules, tags, sources, automation } = resolve(
      { rules: { 'gherkin/max-steps': ['error', { max: 5 }] }, automation: { threshold: 4 } },
      {
        rules: { 'gherkin/max-steps': 'warning', 'cova/no-xpath': 'off' },
        tags: [...standardTags, '@nightly'],
        automation: { regression: 9 },
      },
    );
    // the level of the project, the option of the shared file
    expect(rules.get('gherkin/max-steps')).toMatchObject({
      level: 'warning',
      options: { max: 5 },
      source: 'file2',
    });
    expect(rules.get('gherkin/syntax')!.source).toBeUndefined();
    expect(rules.get('cova/no-xpath')!.level).toBe('off');
    expect(tags).toContain('@nightly');
    expect(automation).toEqual({ threshold: 4, regression: 9 });
    expect(sources).toEqual(['file1', 'file2']);
  });

  it('builds on shared rule sets with extends', () => {
    const strict = defineRules({
      rules: { 'case/max-steps': ['error', { max: 3 }], 'case/title-length': 'error' },
    });
    const { rules } = resolve({ extends: [strict], rules: { 'case/title-length': 'warning' } });
    expect(rules.get('case/max-steps')).toMatchObject({ level: 'error', options: { max: 3 } });
    expect(rules.get('case/title-length')!.level).toBe('warning');
    const loop: RuleSet = {};
    loop.extends = [loop];
    expect(failure(loop)).toBe('file1: extends itself');
  });

  it('names every mistake with its file', () => {
    expect(failure({ rules: { 'case/max-step': 'error' } })).toContain('there is no rule "case/max-step"');
    expect(failure({ rules: { 'case/max-steps': 'fatal' } })).toContain('must be off, warning, error');
    expect(failure({ rules: { 'case/max-steps': ['error', { maximum: 3 }] } })).toContain(
      'has no option "maximum" – only max',
    );
    expect(failure({ rules: { 'case/max-steps': ['error', { max: '3' }] } })).toContain('must be like 15');
    expect(failure({ rules: { 'case/max-steps': ['error', 3] } })).toContain('must be a map');
    expect(failure({ rules: { 'cova/no-hardcoded-credentials': 'off' } })).toContain("can't be changed");
    expect(failure({ rule: {}, tags: ['smoke'] })?.split('\n')).toEqual([
      'file1: unknown key "rule" – only extends, testCase, customRules, rules, tags, automation',
      'file1: tags must be a list of tags that start with @',
    ]);
    expect(failure({ automation: { treshold: 1 } })).toContain('unknown key "treshold"');
    expect(failure({ automation: { threshold: '1' } })).toContain('must be a number');
    expect(failure({ automation: { judgement: 'a' } })).toContain('must be a list of words');
    expect(failure({}, 'nothing')).toBe('file2: must export the result of defineRules({ … }) as default');
    expect(failure({ rules: [] })).toContain('rules must be a map');
    expect(failure({ testCase: { feilds: {} } })).toContain('testCase: unknown key "feilds"');
  });

  it('takes rules of the project and refuses broken ones', () => {
    const rule = caseRule({ id: 'shop/no-basket', describe: 'x', check: () => undefined });
    expect(
      resolve({ customRules: [rule] }, { customRules: [rule], rules: { 'shop/no-basket': 'off' } }).rules,
    ).toHaveProperty('size', resolve().rules.size + 1);
    // the same rule in both files, loaded twice: the level of the shared file stays
    const shared = { customRules: [rule], rules: { 'shop/no-basket': 'warning' as const } };
    expect(resolve(shared, { customRules: [{ ...rule }] }).rules.get('shop/no-basket')!.level).toBe(
      'warning',
    );
    expect(failure({ customRules: [rule, { ...rule }] })).toContain('already');
    expect(failure({ customRules: [{ ...rule, id: 'NoGroup' }] })).toContain('<group>/<name>');
    expect(failure({ customRules: [{ ...rule, id: 'case/max-steps' }] })).toContain('already');
    expect(failure({ customRules: [{ ...rule, scope: 'spec' }] })).toContain('has the scope spec');
    expect(failure({ customRules: [{ ...rule, level: 'x' }] })).toContain('the level of shop/no-basket');
    expect(failure({ customRules: [{ id: 'a/b' }] })).toContain('make every rule with caseRule');
  });
});

describe('runRules', () => {
  it('runs the active rules of a scope with their options', () => {
    const rules = resolve({
      customRules: [
        planRule<{ word: string }>({
          id: 'shop/plan-names-risk',
          level: 'warning',
          options: { word: 'Risk' },
          describe: ({ word }) => `A plan names the ${word}.`,
          check: ({ body }, { word }) => (body.includes(word) ? undefined : `has no ${word}`),
        }),
      ],
    });
    const plan = { folder: 'a', title: 'A', fields: { source: 's', status: 'implemented' }, body: '' };
    expect(runRules(rules, 'plan', plan)).toEqual([
      { level: 'error', rule: 'plan/required-fields', message: 'front matter: created is missing' },
      {
        level: 'error',
        rule: 'plan/implemented-has-specs',
        message: 'status implemented needs the spec files in specs: [...]',
      },
      { level: 'warning', rule: 'shop/plan-names-risk', message: 'has no Risk' },
    ]);
    expect(describeRules(rules, ['plan'])).toContain('A plan names the Risk.');
  });

  it('reports a rule that throws instead of stopping', () => {
    const broken = gherkinRule({
      id: 'shop/broken',
      describe: 'x',
      check: () => {
        throw new Error('oops');
      },
    });
    expect(gherkin('Scenario: a\nWhen b\nThen c', resolve({ customRules: [broken] }))).toEqual([
      'shop/broken: the rule itself failed: oops',
    ]);
  });

  it('checks length and language of a case', () => {
    const rules = resolve({
      rules: { 'case/max-steps': ['error', { max: 1 }], 'case/title-length': ['error', { max: 5 }] },
    });
    const subject = testCase({ steps: ['Open https://shop', 'Order'] });
    expect(runRules(rules, 'case', subject).map(({ rule }) => rule)).toEqual([
      'case/max-steps',
      'case/title-length',
      'case/business-language',
    ]);
    expect(runRules(resolve(), 'case', testCase())).toEqual([]);
  });
});

describe('Gherkin', () => {
  it('accepts a good scenario, English or German, with or without Feature', () => {
    expect(
      gherkin(
        `Feature: Checkout
  Customers order what is in the cart.

  Background:
    Given a customer with a full cart

  @smoke
  Scenario: ordering
    # a comment
    When the customer orders
      | product  |
      | Backpack |
    And confirms
      """
      any text
      """
    Then the confirmation is shown
    But the cart is empty`,
      ),
    ).toEqual([]);
    expect(
      gherkin('Szenario: bestellen\nAngenommen ein Kunde\nWenn er bestellt\nDann sieht er die Bestätigung'),
    ).toEqual([]);
    const outline = 'Scenario Outline: a\nWhen <x>\nThen <y>\nExamples:\n| x | y |\n| 1 | 2 |';
    expect(gherkin(outline)).toEqual([]);
    expect(parseGherkin(outline, testCase()).scenarios[0]).toMatchObject({ outline: true, examples: 1 });
  });

  it('gives And, But and * the keyword before them', () => {
    const { scenarios } = parseGherkin('Given a\nAnd b\nWhen c\n* d\nThen e\nBut f', testCase());
    expect(scenarios[0]!.steps.map(({ keyword }) => keyword)).toEqual([
      'given',
      'given',
      'when',
      'when',
      'then',
      'then',
    ]);
  });

  it('finds what is wrong', () => {
    expect(gherkin('some text')).toContain(
      'gherkin/syntax: Gherkin line 1 is no step or keyword: "some text"',
    );
    expect(gherkin('Feature: a')).toEqual(['gherkin/syntax: Gherkin has no scenario']);
    expect(gherkin('Given a\nThen b')).toEqual([
      'gherkin/scenario-title: Gherkin needs "Scenario: <title>" above the steps',
      'gherkin/given-when-then: the scenario has no When step',
    ]);
    expect(gherkin('Scenario: a\nWhen b\nThen c\nWhen d\nThen e')).toEqual([
      'gherkin/given-when-then: scenario "a": "When d" (line 4) breaks Given, When, Then',
    ]);
    expect(gherkin('Scenario: a\nWhen b\nThen c\nScenario: d\nWhen e\nThen f')).toEqual([
      'gherkin/max-scenarios: Gherkin has 2 scenarios, at most 1',
    ]);
    expect(gherkin(`Scenario: a\nWhen b\nThen c${'\nAnd d'.repeat(9)}`)).toEqual([
      'gherkin/max-steps: scenario "a" has 11 steps, at most 10',
    ]);
    expect(gherkin('Scenario Outline: a\nWhen b\nThen c')).toEqual([
      'gherkin/outline-has-examples: scenario "a" is an outline without Examples',
    ]);
    expect(gherkin('Scenario: a\nWhen b\nThen [data-testid="x"] is shown')).toEqual([
      'gherkin/business-language: Gherkin: "data-testid" is a technical detail – write what the user does or sees',
    ]);
    expect(
      gherkin('Szenario: a\nWenn b\nDann c', resolve({ rules: { 'gherkin/language': 'error' } })),
    ).toEqual(['gherkin/language: Gherkin keywords must be English']);
  });
});

describe('definition of a test case', () => {
  const { testCase: definition } = resolve({
    testCase: {
      kinds: ['manual', 'both'],
      priorities: ['high', 'critical'],
      fields: {
        requirement: { pattern: /^FA-\d+$/g, list: true, required: ['reviewed'], description: 'the FA' },
        risk: { values: ['A', 'B'] },
      },
      sections: {
        steps: { heading: 'Schritte' },
        cleanup: { heading: 'Clean-up', required: true },
      },
    },
  });

  it('checks fields, sections and values', () => {
    expect(checkDefinition(testCase({ kind: 'automated', priority: 'low' }), definition)).toEqual([
      'front matter: kind must be one of manual, both',
      'front matter: priority must be one of high, critical',
      'front matter: requirement is missing',
      'needs ## Clean-up',
    ]);
    const good = testCase({
      fields: { requirement: ['FA-1', 'FA-2'], risk: 'A' },
      sections: { cleanup: ['log out'] },
    });
    expect(checkDefinition(good, definition)).toEqual([]);
    expect(checkDefinition({ ...good, fields: { requirement: '12', risk: ['A'] } }, definition)).toEqual([
      'front matter: requirement "12" must match /^FA-\\d+$/g',
      'front matter: risk must be one value, not a list',
    ]);
    expect(checkDefinition({ ...good, status: 'draft', fields: { risk: 'C' } }, definition)).toEqual([
      'front matter: risk must be one of A, B, not "C"',
    ]);
  });

  it('keeps the former heading readable and own sections before the Gherkin', () => {
    expect(definition.sections.map(({ key }) => key)).toEqual([
      'preconditions',
      'steps',
      'expectedResults',
      'cleanup',
      'gherkin',
    ]);
    expect(definition.sections[1]).toMatchObject({ heading: 'Schritte', aliases: ['Steps'], numbered: true });
  });

  it('explains only what differs from the standard', () => {
    expect(describeDefinition(resolve().testCase)).toEqual([]);
    expect(describeDefinition(definition)).toEqual([
      'kind is one of manual, both.',
      'priority is one of high, critical.',
      'Front matter field "requirement" (required when reviewed; a list; matches /^FA-\\d+$/g): the FA',
      'Front matter field "risk" (optional; one of A, B)',
      'Section "## Schritte" instead of "## Steps" (optional; numbered)',
      'Section "## Clean-up" (required; one entry per line)',
    ]);
  });

  it('refuses definitions that do not work', () => {
    expect(failure({ testCase: { fields: { title: {} } } })).toContain('has this field already');
    expect(failure({ testCase: { fields: { 'a b': {} } } })).toContain('a field name starts with a letter');
    expect(failure({ testCase: { sections: { notes: { heading: 'steps' } } } })).toContain(
      'belongs to steps',
    );
    expect(failure({ testCase: { priorities: ['urgent'] } })).toContain(
      'testCase.priorities must be some of',
    );
    expect(failure({ testCase: { fields: { a: { required: ['done'] } } } })).toContain('a.required must be');
  });
});
