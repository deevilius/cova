import { gherkinRule, type GherkinScenario } from '../model';
import { TECHNICAL_TERMS, technicalTerm } from './technical';

const ORDER = { given: 0, when: 1, then: 2 } as const;

const nameOf = ({ title }: GherkinScenario) => (title ? `scenario "${title}"` : 'the scenario');

/** The rules for the `## Gherkin` section of test cases. */
export const gherkinRules = {
  'gherkin/syntax': gherkinRule({
    id: 'gherkin/syntax',
    level: 'warning',
    describe: 'Every line is Gherkin: Feature, Background, Scenario, Examples, a step, a table or a comment.',
    check: ({ unknown, scenarios }) =>
      unknown.length > 0
        ? unknown.map(({ line, text }) => `Gherkin line ${line} is no step or keyword: "${text}"`)
        : scenarios.length === 0
          ? 'Gherkin has no scenario'
          : undefined,
  }),
  'gherkin/scenario-title': gherkinRule({
    id: 'gherkin/scenario-title',
    level: 'warning',
    describe: 'Steps belong to a "Scenario:" with a title.',
    check: ({ scenarios }) =>
      scenarios.some(({ title }) => !title) ? 'Gherkin needs "Scenario: <title>" above the steps' : undefined,
  }),
  'gherkin/max-scenarios': gherkinRule<{ max: number }>({
    id: 'gherkin/max-scenarios',
    level: 'warning',
    options: { max: 1 },
    describe: ({ max }) =>
      `A case has at most ${max} ${max === 1 ? 'scenario' : 'scenarios'}; more behaviour is another case.`,
    check: ({ scenarios }, { max }) =>
      scenarios.length > max ? `Gherkin has ${scenarios.length} scenarios, at most ${max}` : undefined,
  }),
  'gherkin/given-when-then': gherkinRule<{ require: Array<'given' | 'when' | 'then'> }>({
    id: 'gherkin/given-when-then',
    level: 'warning',
    options: { require: ['when', 'then'] },
    describe: ({ require }) =>
      `The steps are in the order Given, When, Then, without going back; required: ${require.join(', ')}.`,
    check: ({ scenarios, background }, { require }) =>
      scenarios.flatMap((scenario) => {
        const used = new Set([...background, ...scenario.steps].map((step) => step.keyword));
        const missing = require.filter((keyword) => !used.has(keyword));
        const back = scenario.steps.find(
          (step, index) => index > 0 && ORDER[step.keyword] < ORDER[scenario.steps[index - 1]!.keyword],
        );
        return [
          ...missing.map(
            (keyword) => `${nameOf(scenario)} has no ${keyword[0]!.toUpperCase()}${keyword.slice(1)} step`,
          ),
          ...(back
            ? [
                `${nameOf(scenario)}: "${back.written} ${back.text}" (line ${back.line}) breaks Given, When, Then`,
              ]
            : []),
        ];
      }),
  }),
  'gherkin/max-steps': gherkinRule<{ max: number }>({
    id: 'gherkin/max-steps',
    level: 'warning',
    options: { max: 10 },
    describe: ({ max }) => `A scenario has at most ${max} steps.`,
    check: ({ scenarios }, { max }) =>
      scenarios
        .filter(({ steps }) => steps.length > max)
        .map((scenario) => `${nameOf(scenario)} has ${scenario.steps.length} steps, at most ${max}`),
  }),
  'gherkin/outline-has-examples': gherkinRule({
    id: 'gherkin/outline-has-examples',
    level: 'warning',
    describe: 'A Scenario Outline has an Examples table, a plain Scenario has none.',
    check: ({ scenarios }) =>
      scenarios
        .filter(({ outline, examples }) => outline !== examples > 0)
        .map((scenario) =>
          scenario.outline
            ? `${nameOf(scenario)} is an outline without Examples`
            : `${nameOf(scenario)} has Examples – make it a Scenario Outline`,
        ),
  }),
  'gherkin/business-language': gherkinRule<{ terms: string[] }>({
    id: 'gherkin/business-language',
    level: 'warning',
    options: { terms: TECHNICAL_TERMS },
    describe: 'Gherkin is in business language, without selectors, addresses or code.',
    check: ({ text }, { terms }) => {
      const term = technicalTerm(text, terms);
      return term && `Gherkin: "${term}" is a technical detail – write what the user does or sees`;
    },
  }),
  'gherkin/language': gherkinRule<{ language: 'en' | 'de' }>({
    id: 'gherkin/language',
    level: 'off',
    options: { language: 'en' },
    describe: ({ language }) => `The Gherkin keywords are ${language === 'en' ? 'English' : 'German'}.`,
    check: ({ languages }, { language }) =>
      languages.some((used) => used !== language)
        ? `Gherkin keywords must be ${language === 'en' ? 'English' : 'German'}`
        : undefined,
  }),
};
