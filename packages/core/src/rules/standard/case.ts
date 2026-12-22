import { caseRule, type CaseSubject } from '../model';
import { TECHNICAL_TERMS, technicalTerm } from './technical';

const isDone = ({ status }: CaseSubject) => status === 'reviewed' || status === 'published';
const isManual = ({ kind }: CaseSubject) => kind !== 'automated';

/** The rules for test cases (`qa/library/<domain>/<capability>/<ID>.md`). */
export const caseRules = {
  'case/automated-needs-spec': caseRule({
    id: 'case/automated-needs-spec',
    describe: 'A reviewed case of the kind automated or both links its test in "specs".',
    check: (testCase) =>
      testCase.kind !== 'manual' && isDone(testCase) && testCase.specs.length === 0
        ? `kind ${testCase.kind} and status ${testCase.status} need the automated test in specs: [spec/…#<test title>]`
        : undefined,
  }),
  'case/manual-needs-steps': caseRule({
    id: 'case/manual-needs-steps',
    describe: 'A reviewed case of the kind manual or both has steps.',
    check: (testCase) =>
      isManual(testCase) && isDone(testCase) && testCase.steps.length === 0
        ? `kind ${testCase.kind} and status ${testCase.status} need ## Steps`
        : undefined,
  }),
  'case/manual-needs-expected-results': caseRule({
    id: 'case/manual-needs-expected-results',
    describe: 'A reviewed case of the kind manual or both has expected results.',
    check: (testCase) =>
      isManual(testCase) && isDone(testCase) && testCase.expectedResults.length === 0
        ? `kind ${testCase.kind} and status ${testCase.status} need ## Expected results`
        : undefined,
  }),
  'case/manual-without-spec': caseRule({
    id: 'case/manual-without-spec',
    level: 'warning',
    describe: 'A case with linked specs is not of the kind manual.',
    check: (testCase) =>
      testCase.kind === 'manual' && testCase.specs.length > 0
        ? 'kind manual but specs are linked – set kind: both or remove the specs'
        : undefined,
  }),
  'case/published-has-octane-id': caseRule({
    id: 'case/published-has-octane-id',
    level: 'warning',
    describe: 'A published case has its Octane id.',
    check: (testCase) =>
      testCase.status === 'published' && !testCase.octane
        ? 'status published but no octane id – publish it to Octane from COVA Studio'
        : undefined,
  }),
  'case/max-steps': caseRule<{ max: number }>({
    id: 'case/max-steps',
    level: 'off',
    options: { max: 15 },
    describe: ({ max }) => `A case has at most ${max} steps; a longer one is split.`,
    check: ({ steps }, { max }) =>
      steps.length > max ? `has ${steps.length} steps, at most ${max} – split the case` : undefined,
  }),
  'case/title-length': caseRule<{ max: number }>({
    id: 'case/title-length',
    level: 'off',
    options: { max: 100 },
    describe: ({ max }) => `The title has at most ${max} characters.`,
    check: ({ title }, { max }) =>
      title.length > max ? `the title has ${title.length} characters, at most ${max}` : undefined,
  }),
  'case/business-language': caseRule<{ terms: string[] }>({
    id: 'case/business-language',
    level: 'warning',
    options: { terms: TECHNICAL_TERMS },
    describe: 'Steps are in business language: what the user does, no selectors, addresses or code.',
    check: ({ preconditions, steps, expectedResults }, { terms }) => {
      const term = technicalTerm([...preconditions, ...steps, ...expectedResults].join('\n'), terms);
      return term && `"${term}" is a technical detail – write what the user does or sees`;
    },
  }),
};
