import { useEffect, useMemo, useState } from 'react';

import { api, type GateResult, plural, type Release } from '../api';
import { TraceTable } from '../components/TraceTable';

/** Traceability: requirement → ticket → test case → spec → result, for the whole library or one release. */
export function Traceability() {
  const [releases, setReleases] = useState<Release[]>([]);
  const [source, setSource] = useState('');
  const [result, setResult] = useState<GateResult>();
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.releases().then(
      (answer) => setReleases(answer.releases),
      () => setReleases([]),
    );
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(undefined);
    (source ? api.gate(source) : api.trace())
      .then(setResult, (failure: Error) => setError(failure.message))
      .finally(() => setLoading(false));
  }, [source]);

  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    return (result?.rows ?? []).filter((row) => {
      const text = [row.id, row.title, row.capability, row.project, ...row.tickets, ...row.specs]
        .join(' ')
        .toLowerCase();
      return words.every((word) => text.includes(word));
    });
  }, [result, query]);

  const count = (predicate: (row: GateResult['rows'][number]) => boolean) => rows.filter(predicate).length;

  return (
    <div className="screen">
      <h1>Traceability</h1>
      <p className="lead">
        From the requirement (the Confluence pages of a capability) and the Jira ticket to the test case, its
        spec and the last results – locally and in Octane.
      </p>
      <div className="toolbar">
        <select aria-label="Scope" value={source} onChange={(event) => setSource(event.target.value)}>
          <option value="">Whole test library</option>
          {releases.map((release) => (
            <option key={release.version} value={release.version}>
              Release {release.version}
            </option>
          ))}
        </select>
        <input
          className="search"
          type="search"
          placeholder="Filter by case, ticket, capability or spec"
          aria-label="Filter rows"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {result ? (
          <span className="muted">
            {plural(rows.length, 'case')} · {count((row) => !row.octane)} not in Octane ·{' '}
            {count((row) => row.kind !== 'manual' && row.specs.length === 0)} automated without spec ·{' '}
            {count((row) => row.tickets.length === 0)} without ticket
          </span>
        ) : null}
      </div>
      {error ? <p className="error">{error}</p> : null}
      {loading && !result ? <p className="muted">Collecting…</p> : null}
      {result ? <TraceTable rows={rows} /> : null}
    </div>
  );
}
