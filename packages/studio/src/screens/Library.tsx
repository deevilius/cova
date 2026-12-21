import { type FormEvent, useCallback, useEffect, useMemo, useState } from 'react';

import {
  ago,
  api,
  type CaseBody,
  type CaseKind,
  type CasePriority,
  type CaseStatus,
  editorLink,
  type LibraryCase,
  type LibraryInfo,
  plural,
} from '../api';
import { DocTopic } from '../components/DocTopic';
import { useSession } from '../session';

const KINDS: CaseKind[] = ['manual', 'automated', 'both'];
const PRIORITIES: CasePriority[] = ['low', 'medium', 'high', 'critical'];
const STATUSES: CaseStatus[] = ['draft', 'reviewed', 'published', 'obsolete'];

export interface LibraryFilter {
  query: string;
  capability: string;
  status: string;
  kind: string;
  octane: '' | 'in' | 'missing' | 'changed';
  regression: boolean;
}

export const emptyFilter: LibraryFilter = {
  query: '',
  capability: '',
  status: '',
  kind: '',
  octane: '',
  regression: false,
};

/** The cases that pass the filter, grouped by capability in the order of `capabilities.yml`. */
export function filterCases(library: LibraryInfo, filter: LibraryFilter): Array<[string, LibraryCase[]]> {
  const words = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  const matches = (testCase: LibraryCase) => {
    const text = [testCase.id, testCase.title, ...testCase.tags, ...testCase.jira].join(' ').toLowerCase();
    return (
      words.every((word) => text.includes(word)) &&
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

function emptyCase(capability: string): CaseBody {
  return {
    title: '',
    capability,
    kind: 'manual',
    priority: 'medium',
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
  };
}

/** The badges of a case: status, Octane state and the last local result. */
function CaseBadges({ testCase }: { testCase: LibraryCase }) {
  return (
    <>
      <span className={`badge status-${testCase.status}`}>{testCase.status}</span>
      {testCase.octane ? (
        <span
          className={`badge ${testCase.drift ? 'warn' : 'subtle'}`}
          title={testCase.drift ? 'changed since the publish' : undefined}
        >
          Octane {testCase.octane}
          {testCase.drift ? ' · changed' : ''}
        </span>
      ) : null}
      {testCase.local ? (
        <span
          className={`badge result ${testCase.local.status}`}
          title={`${testCase.local.stage}, ${ago(testCase.local.finished)}`}
        >
          {testCase.local.status}
        </span>
      ) : null}
    </>
  );
}

function Lines({ title, values, numbered = false }: { title: string; values: string[]; numbered?: boolean }) {
  if (values.length === 0) {
    return null;
  }
  const List = numbered ? 'ol' : 'ul';
  return (
    <section>
      <h3>{title}</h3>
      <List className="case-lines">
        {values.map((value, index) => (
          <li key={index}>{value}</li>
        ))}
      </List>
    </section>
  );
}

function PublishDialog({
  testCase,
  onCancel,
  onConfirm,
}: {
  testCase: LibraryCase;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="overlay" role="presentation" onMouseDown={onCancel}>
      <div
        className="dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="publish-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <h2 id="publish-title">Publish {testCase.id} to Octane?</h2>
        <p>
          {testCase.octane
            ? `Updates Octane test ${testCase.octane} with your API key.`
            : `Creates a new ${testCase.kind === 'manual' ? 'manual' : 'automated'} test in Octane with your API key.`}{' '}
          COVA then writes the Octane id and <code>status: published</code> into <code>{testCase.file}</code>{' '}
          – commit it through a pull request.
        </p>
        <div className="actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="primary" onClick={onConfirm} autoFocus>
            {testCase.octane ? 'Update in Octane' : 'Create in Octane'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CaseDetail({
  testCase,
  library,
  root,
  onEdit,
  onPublished,
}: {
  testCase: LibraryCase;
  library: LibraryInfo;
  root: string;
  onEdit: () => void;
  onPublished: (message: string) => void;
}) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const publishable = testCase.status === 'reviewed' || testCase.status === 'published';
  const file = `projects/${library.project}/${testCase.file}`;

  const publish = async () => {
    setAsking(false);
    setBusy(true);
    setError(undefined);
    try {
      const result = await api.publishCase(library.project, testCase.id);
      onPublished(`${testCase.id} ${result.created ? 'created' : 'updated'} in Octane as ${result.id}.`);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="panel case-detail" aria-label={`${testCase.id} ${testCase.title}`}>
      <div className="title-row">
        <h2>
          <span className="mono muted">{testCase.id}</span> {testCase.title}
        </h2>
      </div>
      <div className="chips">
        <CaseBadges testCase={testCase} />
      </div>
      <dl className="facts">
        {(
          [
            [
              'Capability',
              library.capabilities.find((entry) => entry.name === testCase.capability)?.title ??
                testCase.capability,
            ],
            ['Kind', testCase.kind],
            ['Priority', testCase.priority],
            ['Regression', testCase.regression ? 'yes' : 'no'],
            ...(testCase.jira.length ? [['Jira', testCase.jira.join(', ')]] : []),
            ...(testCase.tags.length ? [['Tags', testCase.tags.join(', ')]] : []),
            ...(testCase.local
              ? [
                  [
                    'Last local run',
                    `${testCase.local.status} on ${testCase.local.stage}, ${ago(testCase.local.finished)}`,
                  ],
                ]
              : []),
          ] as Array<[string, string]>
        ).map(([label, value]) => (
          <div key={label} className="fact">
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <Lines title="Preconditions" values={testCase.preconditions} />
      <Lines title="Steps" values={testCase.steps} numbered />
      <Lines title="Expected results" values={testCase.expectedResults} />
      {testCase.gherkin ? (
        <section>
          <h3>Gherkin</h3>
          <pre className="log">{testCase.gherkin}</pre>
        </section>
      ) : null}
      {testCase.specs.length ? (
        <section>
          <h3>Automated by</h3>
          <ul className="case-lines">
            {testCase.specs.map((spec) => (
              <li key={`${spec.file}#${spec.test}`}>
                <a className="link" href={editorLink(root, `projects/${library.project}/${spec.file}`)}>
                  {spec.file}
                </a>
                {spec.test ? <span className="muted"> – {spec.test}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {testCase.drift ? (
        <p className="notice">
          The case changed since it was published – publish it again so Octane says the same.
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      <div className="actions start">
        <button type="button" className="primary" onClick={onEdit}>
          Edit
        </button>
        <button
          type="button"
          className="ghost"
          disabled={!publishable || !library.octaneLink || busy}
          title={
            !publishable
              ? 'Only a reviewed case goes to Octane'
              : !library.octaneLink
                ? 'Connect Octane first (Connections)'
                : undefined
          }
          onClick={() => setAsking(true)}
        >
          {busy ? 'Publishing…' : 'Publish to Octane'}
        </button>
        {testCase.octane && library.octaneLink ? (
          <a
            className="ghost"
            href={library.octaneLink.replace('{id}', testCase.octane)}
            target="_blank"
            rel="noreferrer"
          >
            Open in Octane
          </a>
        ) : null}
        <a className="ghost" href={editorLink(root, file)}>
          Open file
        </a>
      </div>
      {asking ? (
        <PublishDialog
          testCase={testCase}
          onCancel={() => setAsking(false)}
          onConfirm={() => void publish()}
        />
      ) : null}
    </article>
  );
}

const toLines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
const toList = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);

function CaseEditor({
  library,
  initial,
  onCancel,
  onSaved,
}: {
  library: LibraryInfo;
  initial: CaseBody;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const [body, setBody] = useState(initial);
  const [text, setText] = useState({
    preconditions: initial.preconditions.join('\n'),
    steps: initial.steps.join('\n'),
    expectedResults: initial.expectedResults.join('\n'),
    specs: initial.specs.join('\n'),
    tags: initial.tags.join(', '),
    jira: initial.jira.join(', '),
  });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof CaseBody>(key: K, value: CaseBody[K]) => setBody({ ...body, [key]: value });
  const area = (key: keyof typeof text, label: string, hint: string, rows = 4) => (
    <label className="field">
      <span>
        {label} <span className="muted">– {hint}</span>
      </span>
      <textarea
        rows={rows}
        value={text[key]}
        onChange={(event) => setText({ ...text, [key]: event.target.value })}
      />
    </label>
  );

  const save = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const saved = await api.saveCase(library.project, {
        ...body,
        preconditions: toLines(text.preconditions),
        steps: toLines(text.steps),
        expectedResults: toLines(text.expectedResults),
        specs: toLines(text.specs),
        tags: toList(text.tags),
        jira: toList(text.jira),
      });
      onSaved(saved.id);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      className="panel form case-editor"
      onSubmit={(event) => void save(event)}
      aria-label="Edit test case"
    >
      <h2>{initial.id ? `Edit ${initial.id}` : `New case ${library.nextId}`}</h2>
      <label className="field">
        <span>Title – what has to work, in business language</span>
        <input required value={body.title} onChange={(event) => set('title', event.target.value)} />
      </label>
      <div className="form-row">
        <label className="field">
          <span>Capability</span>
          <select value={body.capability} onChange={(event) => set('capability', event.target.value)}>
            {library.capabilities.map((capability) => (
              <option key={capability.name} value={capability.name}>
                {capability.title}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Kind</span>
          <select value={body.kind} onChange={(event) => set('kind', event.target.value as CaseKind)}>
            {KINDS.map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Priority</span>
          <select
            value={body.priority}
            onChange={(event) => set('priority', event.target.value as CasePriority)}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority}>{priority}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Status</span>
          <select value={body.status} onChange={(event) => set('status', event.target.value as CaseStatus)}>
            {STATUSES.filter((status) => status !== 'published' || initial.status === 'published').map(
              (status) => (
                <option key={status}>{status}</option>
              ),
            )}
          </select>
        </label>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={body.regression}
          onChange={(event) => set('regression', event.target.checked)}
        />
        Part of the regression set
      </label>
      {area('preconditions', 'Preconditions', 'one per line', 3)}
      {area('steps', 'Steps', 'one per line, in order', 5)}
      {area('expectedResults', 'Expected results', 'one per line', 3)}
      {area('specs', 'Automated by', 'spec/web/cart.spec.ts#test title, one per line', 2)}
      <div className="form-row">
        <label className="field">
          <span>Jira tickets</span>
          <input
            value={text.jira}
            placeholder="SHOP-101"
            onChange={(event) => setText({ ...text, jira: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Tags</span>
          <input value={text.tags} onChange={(event) => setText({ ...text, tags: event.target.value })} />
        </label>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="actions start">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <span className="muted">Saved as a file in qa/library/ – review it in a pull request.</span>
      </div>
    </form>
  );
}

/** Regression library: the reusable regression cases of the project by capability – edit, publish to Octane. */
export function Library() {
  const { project, info } = useSession();
  const [library, setLibrary] = useState<LibraryInfo>();
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState<LibraryFilter>(emptyFilter);
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState<CaseBody>();
  const [message, setMessage] = useState<string>();

  const load = useCallback(
    async (select?: string) => {
      if (!project) {
        return;
      }
      try {
        const next = await api.library(project);
        setLibrary(next);
        setError(undefined);
        if (select) {
          setSelected(select);
        }
      } catch (failure) {
        setError((failure as Error).message);
      }
    },
    [project],
  );

  useEffect(() => {
    setLibrary(undefined);
    setSelected(undefined);
    setEditing(undefined);
    void load();
  }, [load]);

  const groups = useMemo(() => (library ? filterCases(library, filter) : []), [library, filter]);
  const current = library?.cases.find((testCase) => testCase.id === selected);
  const count = groups.reduce((sum, [, cases]) => sum + cases.length, 0);
  const set = <K extends keyof LibraryFilter>(key: K, value: LibraryFilter[K]) =>
    setFilter({ ...filter, [key]: value });

  return (
    <div className="screen">
      <div className="title-row">
        <h1>Regression library</h1>
        {library?.exists ? (
          <button
            type="button"
            className="primary"
            onClick={() => {
              setMessage(undefined);
              setEditing(emptyCase(filter.capability || library.capabilities[0]?.name || ''));
            }}
          >
            New case
          </button>
        ) : null}
      </div>
      <p className="lead">
        {project} · reusable regression cases by business capability. Written and reviewed in Git, published
        to Octane – the official record for every acceptance.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {message ? (
        <p className="passed" role="status">
          {message}
        </p>
      ) : null}
      {library && !library.exists ? (
        <p className="notice">
          {project} has no test library yet: create <code>qa/library/capabilities.yml</code> – see{' '}
          <DocTopic topic="test-library" />.
        </p>
      ) : null}
      {library?.exists ? (
        <>
          <div className="toolbar">
            <input
              className="search"
              type="search"
              placeholder="Filter by id, title, tag or ticket"
              aria-label="Filter cases"
              value={filter.query}
              onChange={(event) => set('query', event.target.value)}
            />
            <select
              aria-label="Capability"
              value={filter.capability}
              onChange={(event) => set('capability', event.target.value)}
            >
              <option value="">All capabilities</option>
              {library.capabilities.map((capability) => (
                <option key={capability.name} value={capability.name}>
                  {capability.title}
                </option>
              ))}
            </select>
            <select
              aria-label="Status"
              value={filter.status}
              onChange={(event) => set('status', event.target.value)}
            >
              <option value="">Any status</option>
              {STATUSES.map((status) => (
                <option key={status}>{status}</option>
              ))}
            </select>
            <select
              aria-label="Kind"
              value={filter.kind}
              onChange={(event) => set('kind', event.target.value)}
            >
              <option value="">Any kind</option>
              {KINDS.map((kind) => (
                <option key={kind}>{kind}</option>
              ))}
            </select>
            <select
              aria-label="Octane"
              value={filter.octane}
              onChange={(event) => set('octane', event.target.value as LibraryFilter['octane'])}
            >
              <option value="">Octane: all</option>
              <option value="in">in Octane</option>
              <option value="missing">not in Octane</option>
              <option value="changed">changed since publish</option>
            </select>
            <label className="check">
              <input
                type="checkbox"
                checked={filter.regression}
                onChange={(event) => set('regression', event.target.checked)}
              />
              Regression only
            </label>
            <span className="muted">
              {plural(count, 'case')} of {library.cases.length}
            </span>
          </div>
          <div className="split">
            <div className="test-list" aria-label="Test cases">
              {groups.length === 0 ? <p className="muted">No case matches.</p> : null}
              {groups.map(([capability, cases]) => (
                <section key={capability} aria-label={capability}>
                  <h3 className="nav-heading">
                    {library.capabilities.find((entry) => entry.name === capability)?.title ?? capability}
                  </h3>
                  {cases.map((testCase) => (
                    <button
                      type="button"
                      key={testCase.id}
                      className={`run-item${testCase.id === selected ? ' active' : ''}`}
                      aria-current={testCase.id === selected}
                      onClick={() => {
                        setSelected(testCase.id);
                        setEditing(undefined);
                        setMessage(undefined);
                      }}
                    >
                      <span className="run-title">
                        <span className="mono muted">{testCase.id}</span> {testCase.title}
                      </span>
                      <span className="chips">
                        <CaseBadges testCase={testCase} />
                      </span>
                    </button>
                  ))}
                </section>
              ))}
            </div>
            <div>
              {editing ? (
                <CaseEditor
                  key={editing.id ?? 'new'}
                  library={library}
                  initial={editing}
                  onCancel={() => setEditing(undefined)}
                  onSaved={(id) => {
                    setEditing(undefined);
                    setMessage(`${id} saved.`);
                    void load(id);
                  }}
                />
              ) : current ? (
                <CaseDetail
                  key={current.id}
                  testCase={current}
                  library={library}
                  root={info.root}
                  onEdit={() => setEditing(bodyOf(current))}
                  onPublished={(text) => {
                    setMessage(text);
                    void load(current.id);
                  }}
                />
              ) : (
                <p className="muted">Pick a case – or create a new one.</p>
              )}
            </div>
          </div>
          {library.problems.length ? (
            <section className="panel" aria-label="Problems">
              <h3>{plural(library.problems.length, 'problem')} found by cova qa check</h3>
              <ul className="checks">
                {library.problems.map((problem, index) => (
                  <li key={index} className={`check-item ${problem.level === 'error' ? 'fail' : 'warn'}`}>
                    <span className="check-icon">{problem.level === 'error' ? '✘' : '!'}</span>
                    <div>
                      <span className="mono">{problem.file}</span>: {problem.message}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
