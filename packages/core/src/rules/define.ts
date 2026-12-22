import {
  type AnyRule,
  RULE_LEVELS,
  type RuleFindings,
  type RuleLevel,
  type RuleOptions,
  type RuleScope,
} from './model';
import { type StandardRuleId, standardRules, standardTags } from './standard';
import { defineTestCase, type TestCaseDefinition, type TestCaseInput } from './testCase';

type OptionsOf<Id extends StandardRuleId> = Parameters<(typeof standardRules)[Id]['describe']>[0];

/** `'error'`, or level and options: `['error', { max: 10 }]`. Options left out keep their value. */
export type RuleSetting<Options = RuleOptions> = RuleLevel | [level: RuleLevel, options: Partial<Options>];

/** The settings by rule id: the standard rules with their options, and the project's own rules. */
export type RuleSettings = { [Id in StandardRuleId]?: RuleSetting<OptionsOf<Id>> } & Record<
  string,
  RuleSetting | undefined
>;

/** Points and words of the automation suggestion; the shared values are in requirements/automation-criteria.md. */
export interface AutomationInput {
  threshold?: number;
  regression?: number;
  priority?: number;
  screenplay?: number;
  acceptance?: number;
  clarified?: number;
  outsideBrowser?: string[];
  judgement?: string[];
}

/** The content of a `cova.rules.ts`, or a part of it that several files share. */
export interface RuleSet {
  /** Other rule sets this one builds on, in this order; its own settings win. */
  extends?: RuleSet[];
  /** What a test case looks like: fields, sections, kinds and priorities. */
  testCase?: TestCaseInput;
  /** Rules of the project itself, made with `caseRule`, `gherkinRule`, `planRule` or `sessionRule`. */
  customRules?: AnyRule[];
  /** Level and options by rule id. */
  rules?: RuleSettings;
  /** Every tag a test may have for `cova/require-test-tag`, e.g. `[...standardTags, '@nightly']`. */
  tags?: string[];
  /** Overrides requirements/automation-criteria.md. */
  automation?: AutomationInput;
}

/** Types a rule set: `export default defineRules({ … })` in `cova.rules.ts`. */
export const defineRules = (rules: RuleSet): RuleSet => rules;

/** A rule with the level and options that apply. */
export interface ActiveRule {
  rule: AnyRule;
  level: RuleLevel;
  options: RuleOptions;
  /** The file that set it last; undefined: the standard. */
  source?: string;
}

/** The rules of a project after all files are put on top of each other. */
export interface ResolvedRules {
  rules: Map<string, ActiveRule>;
  testCase: TestCaseDefinition;
  tags: string[];
  automation: AutomationInput;
  /** The files they come from, the shared one first. */
  sources: string[];
}

/** One `cova.rules.ts`; `source` names it in messages. */
export interface RuleLayer {
  source: string;
  rules: RuleSet;
}

/** Something is wrong in a `cova.rules.ts`. */
export class RulesError extends Error {
  override readonly name = 'RulesError';
}

const SET_KEYS = ['extends', 'testCase', 'customRules', 'rules', 'tags', 'automation'];
const TEST_CASE_KEYS = ['kinds', 'priorities', 'fields', 'sections'];
const WORDS = ['outsideBrowser', 'judgement'];
const POINTS = ['threshold', 'regression', 'priority', 'screenplay', 'acceptance', 'clarified'];
/** The scopes a project may add rules to; the others need COVA or ESLint to run them. */
const CUSTOM_SCOPES: RuleScope[] = ['case', 'gherkin', 'plan', 'session'];

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isTexts = (value: unknown): boolean =>
  Array.isArray(value) && value.every((entry) => typeof entry === 'string');

/** Whether an option keeps the type of its default: a number stays a number, a list a list. */
const sameType = (value: unknown, standard: unknown) =>
  Array.isArray(standard)
    ? Array.isArray(value) && (typeof standard[0] !== 'string' || isTexts(value))
    : typeof value === typeof standard && !Array.isArray(value);

/** A set after the ones it extends. */
function flatten(set: RuleSet, errors: string[], seen: RuleSet[] = []): RuleSet[] {
  if (!isObject(set)) {
    errors.push('must export the result of defineRules({ … }) as default');
    return [];
  }
  if (seen.includes(set)) {
    errors.push('extends itself');
    return [];
  }
  const parents = set.extends ?? [];
  if (!Array.isArray(parents)) {
    errors.push('extends must be a list of rule sets');
    return [set];
  }
  return [...parents.flatMap((parent) => flatten(parent, errors, [...seen, set])), set];
}

function checkShape(set: RuleSet, errors: string[]): boolean {
  const before = errors.length;
  for (const key of Object.keys(set)) {
    if (!SET_KEYS.includes(key)) {
      errors.push(`unknown key "${key}" – only ${SET_KEYS.join(', ')}`);
    }
  }
  if (set.rules !== undefined && !isObject(set.rules)) {
    errors.push('rules must be a map of rule id → level');
  }
  if (set.testCase !== undefined && !isObject(set.testCase)) {
    errors.push('testCase must be a map');
  }
  for (const key of Object.keys(set.testCase ?? {})) {
    if (!TEST_CASE_KEYS.includes(key)) {
      errors.push(`testCase: unknown key "${key}" – only ${TEST_CASE_KEYS.join(', ')}`);
    }
  }
  if (set.customRules !== undefined && !Array.isArray(set.customRules)) {
    errors.push('customRules must be a list');
  }
  if (
    set.tags !== undefined &&
    (!isTexts(set.tags) || set.tags.length === 0 || set.tags.some((tag) => !tag.startsWith('@')))
  ) {
    errors.push('tags must be a list of tags that start with @');
  }
  for (const [key, value] of Object.entries(set.automation ?? {})) {
    if (POINTS.includes(key) ? !Number.isFinite(value) : WORDS.includes(key) ? !isTexts(value) : true) {
      errors.push(
        POINTS.includes(key)
          ? `automation.${key} must be a number`
          : WORDS.includes(key)
            ? `automation.${key} must be a list of words`
            : `automation: unknown key "${key}" – only ${[...POINTS, ...WORDS].join(', ')}`,
      );
    }
  }
  return errors.length === before;
}

function addCustom(rules: Map<string, ActiveRule>, rule: AnyRule, source: string, errors: string[]): void {
  if (!isObject(rule) || typeof rule.id !== 'string' || typeof rule.check !== 'function') {
    errors.push('customRules: make every rule with caseRule, gherkinRule, planRule or sessionRule');
  } else if (!/^[a-z][a-z0-9-]*\/[a-z][a-z0-9-]*$/.test(rule.id)) {
    errors.push(`customRules: "${rule.id}" must look like <group>/<name>, e.g. trading/title-names-order`);
  } else if (!CUSTOM_SCOPES.includes(rule.scope)) {
    errors.push(`customRules: ${rule.id} has the scope ${rule.scope} – only ${CUSTOM_SCOPES.join(', ')}`);
  } else if (!RULE_LEVELS.includes(rule.level)) {
    errors.push(`customRules: the level of ${rule.id} must be ${RULE_LEVELS.join(', ')}`);
  } else {
    const active = rules.get(rule.id);
    if (!active) {
      rules.set(rule.id, { rule, level: rule.level, options: rule.options, source });
    } else if (active.rule !== rule && (rule.id in standardRules || active.source === source)) {
      errors.push(`customRules: there is a rule ${rule.id} already – choose another id`);
    } else {
      // a project may name a rule the shared file has too: what was set for it stays
      rules.set(rule.id, { ...active, rule, options: { ...rule.options, ...active.options } });
    }
  }
}

function applySetting(
  rules: Map<string, ActiveRule>,
  id: string,
  setting: RuleSetting,
  source: string,
  errors: string[],
): void {
  const active = rules.get(id);
  if (!active) {
    errors.push(`rules: there is no rule "${id}" – "cova qa rules" lists them`);
    return;
  }
  const { rule } = active;
  const [level, options] = Array.isArray(setting) ? setting : [setting, {}];
  if (!RULE_LEVELS.includes(level)) {
    errors.push(`rules: the level of ${id} must be ${RULE_LEVELS.join(', ')}`);
    return;
  }
  if (rule.fixed) {
    errors.push(`rules: ${id} can't be changed – ${rule.fixed}`);
    return;
  }
  if (options !== undefined && !isObject(options)) {
    errors.push(`rules: the options of ${id} must be a map`);
    return;
  }
  for (const [key, value] of Object.entries(options ?? {})) {
    if (!(key in rule.options)) {
      const known = Object.keys(rule.options);
      errors.push(
        `rules: ${id} has no option "${key}"${known.length > 0 ? ` – only ${known.join(', ')}` : ''}`,
      );
      return;
    }
    if (!sameType(value, rule.options[key])) {
      errors.push(`rules: the option ${key} of ${id} must be like ${JSON.stringify(rule.options[key])}`);
      return;
    }
  }
  rules.set(id, { rule, level, options: { ...active.options, ...options }, source });
}

/**
 * The rules that apply: the standard, then every layer on top – the shared `cova.rules.ts` of the repository, then
 * the one of the project. Throws a {@link RulesError} that names everything that is wrong.
 */
export function resolveRules(layers: RuleLayer[] = []): ResolvedRules {
  const rules = new Map<string, ActiveRule>(
    Object.values(standardRules).map((rule: AnyRule) => [
      rule.id,
      { rule, level: rule.level, options: rule.options },
    ]),
  );
  const definitions: TestCaseInput[] = [];
  const problems: string[] = [];
  let tags = standardTags;
  let automation: AutomationInput = {};
  let testCase = defineTestCase([], []);
  for (const { source, rules: content } of layers) {
    const errors: string[] = [];
    for (const set of flatten(content, errors)) {
      if (!checkShape(set, errors)) {
        continue;
      }
      for (const rule of set.customRules ?? []) {
        addCustom(rules, rule, source, errors);
      }
      for (const [id, setting] of Object.entries(set.rules ?? {})) {
        if (setting !== undefined) {
          applySetting(rules, id, setting, source, errors);
        }
      }
      if (set.testCase) {
        definitions.push(set.testCase);
      }
      tags = set.tags ?? tags;
      automation = { ...automation, ...set.automation };
    }
    testCase = defineTestCase(definitions, errors);
    problems.push(...errors.map((message) => `${source}: ${message}`));
  }
  if (problems.length > 0) {
    throw new RulesError(problems.join('\n'));
  }
  return { rules, testCase, tags, automation, sources: layers.map(({ source }) => source) };
}

/** A violated rule. */
export interface RuleProblem {
  level: 'error' | 'warning';
  rule: string;
  message: string;
}

/** Runs the active rules of a scope on one subject. A check that throws is reported as an error of its rule. */
export function runRules(resolved: ResolvedRules, scope: RuleScope, subject: unknown): RuleProblem[] {
  return [...resolved.rules.values()].flatMap(({ rule, level, options }) => {
    if (rule.scope !== scope || level === 'off' || !rule.check) {
      return [];
    }
    let findings: RuleFindings;
    try {
      findings = rule.check(subject, options);
    } catch (error) {
      return [
        {
          level: 'error' as const,
          rule: rule.id,
          message: `the rule itself failed: ${error instanceof Error ? error.message : String(error)}`,
        },
      ];
    }
    return [findings ?? []]
      .flat()
      .filter(Boolean)
      .map((message) => ({ level, rule: rule.id, message }));
  });
}

/** The active rules of some scopes as sentences, for the AI assistant. */
export function describeRules(resolved: ResolvedRules, scopes: RuleScope[]): string[] {
  return [...resolved.rules.values()]
    .filter(({ rule, level }) => scopes.includes(rule.scope) && level !== 'off')
    .map(({ rule, options }) => rule.describe(options));
}
