import { useCallback, useEffect, useMemo, useState } from 'react';

import { api, type CaseBody, type LibraryInfo, plural } from '../api';
import { bodyOf, emptyCase, emptyFilter, filterCases, KINDS, type LibraryFilter, STATUSES } from '../cases';
import { CapabilityOptions } from '../components/CapabilityOptions';
import { CaseBadges } from '../components/CaseBadges';
import { DocTopic } from '../components/DocTopic';
import { navigate, useSearch } from '../routes';
import { useSession } from '../session';
import { CaseDetail } from './library/CaseDetail';
import { CaseEditor } from './library/CaseEditor';

/** Regression library: the reusable regression cases of the project by domain and capability – edit, publish to Octane. */
export function Library() {
  const { project, title, info } = useSession();
  const [library, setLibrary] = useState<LibraryInfo>();
  const [error, setError] = useState<string>();
  const [filter, setFilter] = useState<LibraryFilter>(emptyFilter);
  const [selected, setSelected] = useState<string>();
  const wanted = useSearch().get('case') ?? undefined;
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
    setSelected(wanted);
    setEditing(undefined);
    void load();
  }, [load, wanted]);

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
              const first = library.capabilities.find(
                (entry) => !filter.domain || entry.domain === filter.domain,
              );
              setEditing(emptyCase(filter.capability || first?.name || '', library.definition));
            }}
          >
            New case
          </button>
        ) : null}
      </div>
      <p className="lead">
        {title} · reusable regression cases by domain and business capability. Written and reviewed in Git
        {library?.usesOctane === false
          ? '.'
          : ', published to Octane – the official record for every acceptance.'}
      </p>
      {error ? <p className="error">{error}</p> : null}
      {message ? (
        <p className="passed" role="status">
          {message}
        </p>
      ) : null}
      {library && !library.exists ? (
        <p className="notice">
          {title} has no test library yet: create <code>qa/library/capabilities.yml</code> – see{' '}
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
              aria-label="Domain"
              value={filter.domain}
              onChange={(event) => setFilter({ ...filter, domain: event.target.value, capability: '' })}
            >
              <option value="">All domains</option>
              {library.domains.map((domain) => (
                <option key={domain.name} value={domain.name}>
                  {domain.title}
                </option>
              ))}
            </select>
            <select
              aria-label="Capability"
              value={filter.capability}
              onChange={(event) => set('capability', event.target.value)}
            >
              <option value="">All capabilities</option>
              <CapabilityOptions library={library} domain={filter.domain} />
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
            {library.usesOctane ? (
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
            ) : null}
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
              {library.cases.length === 0 ? (
                <div className="notice">
                  <p>
                    <strong>No test case yet.</strong> Start from a ticket: an agent drafts its cases, you
                    review them. Or write the first one yourself with “New case”.
                  </p>
                  <button type="button" className="ghost" onClick={() => navigate('/')}>
                    Go to My tickets
                  </button>
                </div>
              ) : groups.length === 0 ? (
                <p className="muted">
                  No case matches.{' '}
                  <button type="button" className="link" onClick={() => setFilter(emptyFilter)}>
                    Clear the filter
                  </button>
                </p>
              ) : null}
              {groups.map(([capability, cases], index) => (
                <section key={capability} aria-label={capability}>
                  {cases[0]!.domain !== groups[index - 1]?.[1][0]?.domain ? (
                    <h2 className="list-heading">
                      {library.domains.find((entry) => entry.name === cases[0]!.domain)?.title ??
                        cases[0]!.domain}
                    </h2>
                  ) : null}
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
