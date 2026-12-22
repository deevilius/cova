/** What a violated rule does: nothing, a hint, or a failed `cova qa check` / `npm run lint`. */
export type RuleLevel = 'off' | 'warning' | 'error';

/** The limits and words of a rule, e.g. `{ max: 10 }`. */
export type RuleOptions = Record<string, unknown>;

/**
 * What a rule looks at:
 *
 * - `case` – a test case of `qa/library/`,
 * - `gherkin` – the `## Gherkin` section of a test case,
 * - `plan` / `session` – a test plan or an exploration report in `qa/`,
 * - `library` / `artefact` – several files at once; COVA runs these itself, only level and options can change,
 * - `spec` – the code of the tests; checked by ESLint (`eslint/cova-rules`), only level and options can change.
 */
export type RuleScope = 'case' | 'gherkin' | 'plan' | 'session' | 'library' | 'artefact' | 'spec';

export const RULE_LEVELS: readonly RuleLevel[] = ['off', 'warning', 'error'];

export const CASE_STATUSES = ['draft', 'reviewed', 'published', 'obsolete'] as const;
export const CASE_KINDS = ['manual', 'automated', 'both'] as const;
export const CASE_PRIORITIES = ['low', 'medium', 'high', 'critical'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export type CaseKind = (typeof CASE_KINDS)[number];
export type CasePriority = (typeof CASE_PRIORITIES)[number];

/** A test case as a rule sees it. */
export interface CaseSubject {
  id: string;
  title: string;
  capability: string;
  kind: CaseKind;
  priority: CasePriority;
  regression: boolean;
  status: CaseStatus;
  specs: Array<{ file: string; test?: string }>;
  tags: string[];
  jira: string[];
  octane?: string;
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
  gherkin?: string;
  /** The project's own front matter fields (`testCase.fields`). */
  fields?: Record<string, string | string[]>;
  /** The project's own sections (`testCase.sections`). */
  sections?: Record<string, string[]>;
}

/** A test plan or an exploration report as a rule sees it. */
export interface ArtefactSubject {
  /** The folder, e.g. `shop-basics` or `2026-12-14-login`. */
  folder: string;
  title: string;
  /** The front matter: text or lists. */
  fields: Record<string, string | string[]>;
  /** The Markdown below the front matter. */
  body: string;
}

export interface GherkinStep {
  /** `And`, `But` and `*` count as the keyword before them. */
  keyword: 'given' | 'when' | 'then';
  /** The keyword as written, e.g. `And` or `Dann`. */
  written: string;
  text: string;
  /** Line in the Gherkin section, from 1. */
  line: number;
}

export interface GherkinScenario {
  /** Empty for steps without a `Scenario:` line above them. */
  title: string;
  /** `Scenario Outline` */
  outline: boolean;
  /** Number of `Examples:` tables. */
  examples: number;
  tags: string[];
  steps: GherkinStep[];
  line: number;
}

/** A `## Gherkin` section as a rule sees it. */
export interface GherkinSubject {
  /** The case the section belongs to. */
  testCase: CaseSubject;
  text: string;
  feature?: string;
  background: GherkinStep[];
  scenarios: GherkinScenario[];
  /** Lines that are no Gherkin. */
  unknown: Array<{ line: number; text: string }>;
  /** Languages of the keywords used. */
  languages: Array<'en' | 'de'>;
}

/** What a check found: nothing, one message or several. */
export type RuleFindings = string | string[] | undefined;

/**
 * One rule: a module of its own with everything that belongs to it – the check, its default level and options, and
 * the sentence that explains it to testers (`cova qa rules`) and to the AI assistant that writes test cases.
 */
export interface Rule<Subject = unknown, Options extends RuleOptions = RuleOptions> {
  /** `<group>/<name>`, e.g. `gherkin/max-steps`. */
  id: string;
  scope: RuleScope;
  level: RuleLevel;
  options: Options;
  /** What has to be true, as an instruction: "A scenario has at most 10 steps." */
  describe: (options: Options) => string;
  /** Missing for rules COVA or ESLint checks itself (scopes `library`, `artefact`, `spec`). */
  check?: (subject: Subject, options: Options) => RuleFindings;
  /** Why the rule can't be changed in `cova.rules.ts`. */
  fixed?: string;
}

/** Any rule, whatever its subject and options. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRule = Rule<any, any>;

/** What a rule module states; level and options have defaults (`error`, none). */
export type RuleInput<Subject, Options extends RuleOptions> = {
  id: string;
  level?: RuleLevel;
  describe: string | ((options: Options) => string);
  check: (subject: Subject, options: Options) => RuleFindings;
} & (Record<string, never> extends Options ? { options?: Options } : { options: Options });

const factory =
  <Subject>(scope: RuleScope) =>
  <Options extends RuleOptions = Record<string, never>>(
    input: RuleInput<Subject, Options>,
  ): Rule<Subject, Options> => {
    const { describe } = input;
    return {
      id: input.id,
      scope,
      level: input.level ?? 'error',
      options: input.options ?? ({} as Options),
      describe: typeof describe === 'string' ? () => describe : describe,
      check: input.check,
    };
  };

/** A rule for test cases (`qa/library/`). */
export const caseRule = factory<CaseSubject>('case');
/** A rule for the `## Gherkin` section of test cases. */
export const gherkinRule = factory<GherkinSubject>('gherkin');
/** A rule for test plans (`qa/features/<feature>/plan.md`). */
export const planRule = factory<ArtefactSubject>('plan');
/** A rule for exploration reports (`qa/sessions/<session>/report.md`). */
export const sessionRule = factory<ArtefactSubject>('session');
