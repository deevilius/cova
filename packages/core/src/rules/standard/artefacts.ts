import { type ArtefactSubject, planRule, type Rule, sessionRule } from '../model';

const missing = ({ fields }: ArtefactSubject, required: string[]) =>
  required
    .filter((key) => !fields[key] || fields[key].length === 0)
    .map((key) => `front matter: ${key} is missing`);

/** The rules for test plans, exploration reports, their evidence and page snapshots. */
export const artefactRules = {
  'plan/required-fields': planRule<{ fields: string[] }>({
    id: 'plan/required-fields',
    options: { fields: ['source', 'created'] },
    describe: ({ fields }) => `The front matter of a test plan has ${fields.join(', ')}.`,
    check: (plan, { fields }) => missing(plan, fields),
  }),
  'plan/implemented-has-specs': planRule({
    id: 'plan/implemented-has-specs',
    describe: 'An implemented plan lists its spec files in "specs".',
    check: ({ fields }) =>
      fields.status === 'implemented' && !fields.specs?.length
        ? 'status implemented needs the spec files in specs: [...]'
        : undefined,
  }),
  'session/required-fields': sessionRule<{ fields: string[] }>({
    id: 'session/required-fields',
    options: { fields: ['date', 'charter'] },
    describe: ({ fields }) => `The front matter of an exploration report has ${fields.join(', ')}.`,
    check: (session, { fields }) => missing(session, fields),
  }),
  'artefact/evidence-size': {
    id: 'artefact/evidence-size',
    scope: 'artefact',
    level: 'error',
    options: { maxKb: 500 },
    describe: ({ maxKb }) => `A file in assets/ has at most ${maxKb} KB.`,
  } satisfies Rule<unknown, { maxKb: number }>,
  'artefact/page-age': {
    id: 'artefact/page-age',
    scope: 'artefact',
    level: 'warning',
    options: { maxDays: 90 },
    describe: ({ maxDays }) => `A kept page snapshot is at most ${maxDays} days old.`,
  } satisfies Rule<unknown, { maxDays: number }>,
};
