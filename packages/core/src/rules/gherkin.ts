import type { CaseSubject, GherkinScenario, GherkinStep, GherkinSubject } from './model';

type Language = 'en' | 'de';
type Header = 'feature' | 'background' | 'rule' | 'outline' | 'scenario' | 'examples';

/** Keywords of the headers (`<keyword>:`) in both languages. */
const HEADERS: Record<Language, Record<Header, string[]>> = {
  en: {
    feature: ['Feature'],
    background: ['Background'],
    rule: ['Rule'],
    outline: ['Scenario Outline', 'Scenario Template'],
    scenario: ['Scenario', 'Example'],
    examples: ['Examples', 'Scenarios'],
  },
  de: {
    feature: ['Funktionalität', 'Funktion'],
    background: ['Grundlage', 'Hintergrund', 'Voraussetzungen', 'Vorbedingungen'],
    rule: ['Rule', 'Regel'],
    outline: ['Szenariogrundriss', 'Szenarien'],
    scenario: ['Szenario', 'Beispiel'],
    examples: ['Beispiele'],
  },
};

/** Keywords of the steps; `and` continues the step before. */
const STEPS: Record<Language, Record<'given' | 'when' | 'then' | 'and', string[]>> = {
  en: { given: ['Given'], when: ['When'], then: ['Then'], and: ['And', 'But'] },
  de: {
    given: ['Angenommen', 'Gegeben sei', 'Gegeben seien', 'Gegeben ist', 'Gegeben sind'],
    when: ['Wenn'],
    then: ['Dann'],
    and: ['Und', 'Aber'],
  },
};

interface Keyword<Kind> {
  kind: Kind;
  language: Language;
  written: string;
  rest: string;
}

function find<Kind extends string>(
  table: Record<Language, Record<Kind, string[]>>,
  line: string,
  end: string,
): Keyword<Kind> | undefined {
  for (const language of ['en', 'de'] as const) {
    for (const [kind, words] of Object.entries(table[language]) as Array<[Kind, string[]]>) {
      const written = words.find((word) => line.startsWith(word + end));
      if (written) {
        return { kind, language, written, rest: line.slice(written.length + end.length).trim() };
      }
    }
  }
  return undefined;
}

/**
 * Reads the Gherkin of a test case, with English or German keywords. Unlike a `.feature` file the section may hold
 * just the scenario, or just its steps. Lines that are no Gherkin are collected in `unknown`, never thrown.
 */
export function parseGherkin(text: string, testCase: CaseSubject): GherkinSubject {
  const result: GherkinSubject = {
    testCase,
    text,
    background: [],
    scenarios: [],
    unknown: [],
    languages: [],
  };
  const languages = new Set<Language>();
  /** The steps the next step line belongs to; undefined: the next one opens a scenario without title. */
  let steps: GherkinStep[] | undefined;
  let scenario: GherkinScenario | undefined;
  /** Free text is allowed between a header and its first step. */
  let description = false;
  let tags: string[] = [];
  let docString: string | undefined;

  text.split(/\r?\n/).forEach((raw, index) => {
    const line = raw.trim();
    const number = index + 1;
    if (docString) {
      docString = line === docString ? undefined : docString;
      return;
    }
    if (!line || line.startsWith('#') || line.startsWith('|')) {
      return;
    }
    if (line.startsWith('"""') || line.startsWith('```')) {
      docString = line.slice(0, 3);
      return;
    }
    if (line.startsWith('@')) {
      tags = line.split(/\s+/);
      return;
    }
    const header = find(HEADERS, line, ':');
    if (header) {
      languages.add(header.language);
      description = true;
      if (header.kind === 'feature') {
        result.feature = header.rest;
      } else if (header.kind === 'background') {
        steps = result.background;
      } else if (header.kind === 'examples') {
        if (scenario) {
          scenario.examples++;
        } else {
          result.unknown.push({ line: number, text: line });
        }
      } else if (header.kind !== 'rule') {
        scenario = {
          title: header.rest,
          outline: header.kind === 'outline',
          examples: 0,
          tags,
          steps: [],
          line: number,
        };
        steps = scenario.steps;
        result.scenarios.push(scenario);
      }
      tags = [];
      return;
    }
    const step =
      find(STEPS, line, ' ') ??
      (line.startsWith('* ')
        ? { kind: 'and' as const, language: undefined, written: '*', rest: line.slice(2).trim() }
        : undefined);
    if (step) {
      if (step.language) {
        languages.add(step.language);
      }
      if (!steps) {
        scenario = { title: '', outline: false, examples: 0, tags, steps: [], line: number };
        steps = scenario.steps;
        result.scenarios.push(scenario);
      }
      steps.push({
        keyword: step.kind === 'and' ? (steps.at(-1)?.keyword ?? 'given') : step.kind,
        written: step.written,
        text: step.rest,
        line: number,
      });
      description = false;
      return;
    }
    if (!description) {
      result.unknown.push({ line: number, text: line });
    }
  });
  result.languages = [...languages];
  return result;
}
