import type { Rule, RuleLevel } from '../model';

type NoOptions = Record<string, never>;

const libraryRule = (id: string, level: RuleLevel, text: string): Rule<unknown, NoOptions> => ({
  id,
  scope: 'library',
  level,
  options: {},
  describe: () => text,
});

/** Rules over several files of the test library: cases, specs and the last publish to Octane. */
export const libraryRules = {
  'library/spec-names-case': libraryRule(
    'library/spec-names-case',
    'warning',
    "The spec a case links names the case with testCase('<ID>').",
  ),
  'library/case-lists-spec': libraryRule(
    'library/case-lists-spec',
    'warning',
    "A case lists every spec that names it with testCase('<ID>').",
  ),
  'library/no-obsolete-case': libraryRule(
    'library/no-obsolete-case',
    'warning',
    'No spec names an obsolete case.',
  ),
  'library/published-hash': libraryRule(
    'library/published-hash',
    'warning',
    'A case with an Octane id has the content hash of its publish.',
  ),
  'library/changed-since-publish': libraryRule(
    'library/changed-since-publish',
    'warning',
    'A case that changed since its publish to Octane is published again.',
  ),
};
