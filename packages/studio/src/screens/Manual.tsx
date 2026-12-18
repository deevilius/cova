import { useEffect, useMemo, useState } from 'react';

import { api, type ManualCase, type ManualInfo, type ManualState, plural, type Release } from '../api';
import { useSession } from '../session';

export const STATE_LABEL: Record<ManualState, string> = {
  'not-in-octane': 'not in Octane',
  'not-run': 'not run',
  open: 'open',
  failed: 'failed',
  blocked: 'blocked',
  passed: 'passed',
};

/** Worklist order: what still needs a tester first, passed last. */
const ORDER: ManualState[] = ['failed', 'blocked', 'open', 'not-run', 'not-in-octane', 'passed'];

const STATE_CLASS: Record<ManualState, string> = {
  'not-in-octane': 'danger',
  'not-run': 'subtle',
  open: 'warn',
  failed: 'danger',
  blocked: 'warn',
  passed: 'ok',
};

/** The cases in worklist order, filtered by state and text. */
export function sortManual(cases: ManualCase[], state: ManualState | '', query: string): ManualCase[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return cases
    .filter((testCase) => !state || testCase.state === state)
    .filter((testCase) => {
      const text = [testCase.id, testCase.title, testCase.capability, testCase.project]
        .join(' ')
        .toLowerCase();
      return words.every((word) => text.includes(word));
    })
    .sort((a, b) => ORDER.indexOf(a.state) - ORDER.indexOf(b.state) || a.id.localeCompare(b.id));
}

function Steps({ testCase }: { testCase: ManualCase }) {
  return (
    <div className="manual-steps">
      {testCase.preconditions.length ? (
        <>
          <h4>Preconditions</h4>
          <ul className="case-lines">
            {testCase.preconditions.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </>
      ) : null}
      <h4>Steps</h4>
      <ol className="case-lines">
        {testCase.steps.map((line, index) => (
          <li key={index}>{line}</li>
        ))}
      </ol>
      {testCase.expectedResults.length ? (
        <>
          <h4>Expected results</h4>
          <ul className="case-lines">
            {testCase.expectedResults.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </>
      ) : null}
      {testCase.runs.length ? (
        <>
          <h4>Runs in Octane</h4>
          <ul className="case-lines">
            {testCase.runs.map((run) => (
              <li key={run.id} className={run.onStage ? undefined : 'muted'}>
                {run.url ? (
                  <a className="link" href={run.url} target="_blank" rel="noreferrer">
                    {run.id}
                  </a>
                ) : (
                  run.id
                )}{' '}
                {run.status}
                {run.started ? ` · ${run.started.slice(0, 10)}` : ''}
                {run.environment.length ? ` · ${run.environment.join(', ')}` : ''}
                {run.release ? ` · ${run.release}` : ''}
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

/** Manual testing: the manual cases of a release or the library and their state in Octane, where they are run. */
export function Manual() {
  const { stages } = useSession();
  const [releases, setReleases] = useState<Release[]>([]);
  const [version, setVersion] = useState('');
  const [stage, setStage] = useState('');
  const [info, setInfo] = useState<ManualInfo>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [state, setState] = useState<ManualState | ''>('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string>();

  useEffect(() => {
    api.releases().then(
      (answer) => setReleases(answer.releases),
      () => setReleases([]),
    );
  }, []);

  useEffect(() => {
    setLoading(true);
    setError(undefined);
    api
      .manual({ ...(version ? { version } : {}), ...(stage ? { stage } : {}) })
      .then(setInfo, (failure: Error) => setError(failure.message))
      .finally(() => setLoading(false));
  }, [version, stage]);

  const cases = useMemo(() => sortManual(info?.cases ?? [], state, query), [info, state, query]);

  return (
    <div className="screen">
      <h1>Manual testing</h1>
      <p className="lead">
        Manual cases are run in Octane – the record with the evidence. Here is what is still to do on a stage,
        with the steps to read along and links into Octane.
      </p>
      <div className="toolbar">
        <select aria-label="Scope" value={version} onChange={(event) => setVersion(event.target.value)}>
          <option value="">Whole test library</option>
          {releases.map((release) => (
            <option key={release.version} value={release.version}>
              Release {release.version}
            </option>
          ))}
        </select>
        <select aria-label="Stage" value={stage} onChange={(event) => setStage(event.target.value)}>
          <option value="">
            {info?.stage && !stage ? `Stage of the release (${info.stage})` : 'Any stage'}
          </option>
          {stages.map((candidate) => (
            <option key={candidate.name} value={candidate.name}>
              {candidate.name}
            </option>
          ))}
        </select>
        <input
          className="search"
          type="search"
          placeholder="Filter by case, title or capability"
          aria-label="Filter cases"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </div>
      {error ? <p className="error">{error}</p> : null}
      {info?.octane === 'not connected' ? (
        <p className="notice">Octane is not connected – connect it under Connections to see the runs.</p>
      ) : null}
      {info?.error ? <p className="error">{info.error}</p> : null}
      {loading && !info ? <p className="muted">Asking Octane…</p> : null}
      {info ? (
        <>
          <div className="chips" role="group" aria-label="Filter by state">
            <button
              type="button"
              className={`chip${state === '' ? ' on' : ''}`}
              aria-pressed={state === ''}
              onClick={() => setState('')}
            >
              all {info.cases.length}
            </button>
            {ORDER.map((name) => (
              <button
                type="button"
                key={name}
                className={`chip${state === name ? ' on' : ''}`}
                aria-pressed={state === name}
                onClick={() => setState(state === name ? '' : name)}
              >
                {STATE_LABEL[name]} {info.counts[name]}
              </button>
            ))}
          </div>
          {info.cases.length === 0 ? (
            <p className="muted">
              No manual case in {info.scope === 'library' ? 'the test library' : `release ${info.scope}`}.
            </p>
          ) : (
            <table className="table manual" aria-label="Manual cases">
              <thead>
                <tr>
                  <th>Case</th>
                  <th>State{info.stage ? ` on ${info.stage}` : ''}</th>
                  <th>Last run</th>
                  <th>Octane</th>
                </tr>
              </thead>
              <tbody>
                {cases.map((testCase) => (
                  <ManualRow
                    key={testCase.id}
                    testCase={testCase}
                    open={open === testCase.id}
                    onToggle={() => setOpen(open === testCase.id ? undefined : testCase.id)}
                  />
                ))}
              </tbody>
            </table>
          )}
          {cases.length === 0 && info.cases.length > 0 ? <p className="muted">No case matches.</p> : null}
          <p className="muted">
            {plural(info.counts.passed, 'case')} passed of {info.cases.length}
            {info.stage ? ` on ${info.stage}` : ''}.
          </p>
        </>
      ) : null}
    </div>
  );
}

function ManualRow({
  testCase,
  open,
  onToggle,
}: {
  testCase: ManualCase;
  open: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr>
        <td>
          <button type="button" className="case-toggle" aria-expanded={open} onClick={onToggle}>
            <span className="mono muted">{testCase.id}</span> {testCase.title}
          </button>
          <div className="muted">
            {testCase.project} · {testCase.capability} · {testCase.priority}
          </div>
        </td>
        <td>
          <span className={`badge ${STATE_CLASS[testCase.state]}`}>{STATE_LABEL[testCase.state]}</span>
          {testCase.drift ? (
            <span
              className="badge warn"
              title="The case changed since its publish – Octane may show older steps"
            >
              changed
            </span>
          ) : null}
        </td>
        <td className="muted">
          {testCase.run
            ? `${testCase.run.status}${testCase.run.started ? ` · ${testCase.run.started.slice(0, 10)}` : ''}`
            : '–'}
        </td>
        <td>
          {testCase.testUrl ? (
            <a className="link" href={testCase.testUrl} target="_blank" rel="noreferrer">
              Test {testCase.octane}
            </a>
          ) : testCase.octane ? (
            <span className="mono">{testCase.octane}</span>
          ) : (
            <span className="muted">publish it in the test library</span>
          )}
          {testCase.run?.url ? (
            <>
              {' · '}
              <a className="link" href={testCase.run.url} target="_blank" rel="noreferrer">
                Run {testCase.run.id}
              </a>
            </>
          ) : null}
        </td>
      </tr>
      {open ? (
        <tr className="manual-detail">
          <td colSpan={4}>
            <Steps testCase={testCase} />
          </td>
        </tr>
      ) : null}
    </>
  );
}
