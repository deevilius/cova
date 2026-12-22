import type { CaseBody, CaseKind, CaseStatus, LibraryCase, LibraryInfo } from './api';

/** The test cases of a regression library as the screens use them: values, filter and the body to save. */

export const KINDS: CaseKind[] = ['manual', 'automated', 'both'];
export const STATUSES: CaseStatus[] = ['draft', 'reviewed', 'published', 'obsolete'];

export interface LibraryFilter {
  query: string;
  domain: string;
  capability: string;
  status: string;
  kind: string;
  octane: '' | 'in' | 'missing' | 'changed';
  regression: boolean;
}

export const emptyFilter: LibraryFilter = {
  query: '',
  domain: '',
  capability: '',
  status: '',
  kind: '',
  octane: '',
  regression: false,
};

/** The cases that pass the filter, grouped by capability in the order of the domains. */
export function filterCases(library: LibraryInfo, filter: LibraryFilter): Array<[string, LibraryCase[]]> {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (testCase: LibraryCase) => {
    const text = [testCase.id, testCase.title, ...testCase.tags, ...testCase.jira].join(' ').toLowerCase();
    return (
      words.every((word) => text.includes(word)) &&
      (!filter.domain || testCase.domain === filter.domain) &&
      (!filter.capability || testCase.capability === filter.capability) &&
      (!filter.status || testCase.status === filter.status) &&
      (!filter.kind || testCase.kind === filter.kind) &&
      (!filter.regression || testCase.regression) &&
      (filter.octane === '' ||
        (filter.octane === 'in' && Boolean(testCase.octane)) ||
        (filter.octane === 'missing' && !testCase.octane) ||
        (filter.octane === 'changed' && testCase.drift))
    );
  };
  const order = library.capabilities.map((capability) => capability.name);
  const groups = new Map<string, LibraryCase[]>();
  for (const testCase of library.cases.filter(matches)) {
    groups.set(testCase.capability, [...(groups.get(testCase.capability) ?? []), testCase]);
  }
  return [...groups].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
}

/** The form of a new case. */
export function emptyCase(capability: string, { kinds, priorities }: LibraryInfo['definition']): CaseBody {
  return {
    title: '',
    capability,
    kind: kinds.includes('manual') ? 'manual' : kinds[0]!,
    priority: priorities.includes('medium') ? 'medium' : priorities[0]!,
    regression: true,
    status: 'draft',
    specs: [],
    tags: [],
    jira: [],
    preconditions: [],
    steps: [],
    expectedResults: [],
  };
}

/** An existing case as the body to save it with. */
export function bodyOf(testCase: LibraryCase): CaseBody {
  return {
    id: testCase.id,
    title: testCase.title,
    capability: testCase.capability,
    kind: testCase.kind,
    priority: testCase.priority,
    regression: testCase.regression,
    status: testCase.status,
    specs: testCase.specs.map((spec) => (spec.test ? `${spec.file}#${spec.test}` : spec.file)),
    tags: testCase.tags,
    jira: testCase.jira,
    preconditions: testCase.preconditions,
    steps: testCase.steps,
    expectedResults: testCase.expectedResults,
    ...(testCase.gherkin ? { gherkin: testCase.gherkin } : {}),
    ...(testCase.fields ? { fields: testCase.fields } : {}),
    ...(testCase.sections ? { sections: testCase.sections } : {}),
  };
}
