import { useState } from 'react';

import { ago, duration, type FailedTest, type RunInfo, total } from '../api';
import { OutcomeBar, OutcomeCounts } from '../components/Outcome';
import { useSession } from '../session';
import { useResults } from '../useResults';

/** The last run per project × stage – the selected one with its failed and flaky tests and their errors. */
export function Results() {
  const { project } = useSession();
  const { runs, error } = useResults();
  const [selected, setSelected] = useState<string>();
  const [openTest, setOpenTest] = useState<string>();

  if (error) {
    return (
      <div className="screen">
        <h1>Results</h1>
        <p className="error">{error}</p>
      </div>
    );
  }
  if (!runs) {
    return (
      <div className="screen">
        <h1>Results</h1>
        <p className="muted">Loading…</p>
      </div>
    );
  }

  const ordered = [...runs].sort(
    (a, b) => Number(b.project === project) - Number(a.project === project) || b.finished - a.finished,
  );
  const keyOf = (run: RunInfo) => `${run.project}/${run.stage}`;
  const current = ordered.find((run) => keyOf(run) === selected) ?? ordered[0];
  const tests: Array<{ test: FailedTest; status: 'failed' | 'flaky' }> = current
    ? [
        ...current.summary.failures.map((test) => ({ test, status: 'failed' as const })),
        ...current.summary.flakes.map((test) => ({ test, status: 'flaky' as const })),
      ]
    : [];

  return (
    <div className="screen">
      <h1>Results</h1>
      {ordered.length === 0 ? (
        <p className="muted">No results yet. Run tests with “cova run” – the results show up here.</p>
      ) : (
        <div className="split">
          <ul className="run-list" aria-label="Runs">
            {ordered.map((run) => (
              <li key={keyOf(run)}>
                <button
                  type="button"
                  className={`run-item${current && keyOf(current) === keyOf(run) ? ' active' : ''}`}
                  aria-pressed={current ? keyOf(current) === keyOf(run) : false}
                  onClick={() => {
                    setSelected(keyOf(run));
                    setOpenTest(undefined);
                  }}
                >
                  <span className="run-title">
                    <span className={run.summary.failed > 0 ? 'failed' : 'passed'}>
                      {run.summary.failed > 0 ? '✘' : '✔'}
                    </span>{' '}
                    {run.project} · {run.stage}
                  </span>
                  <OutcomeCounts counts={run.summary} />
                  <span className="muted">
                    {total(run.summary)} tests · {duration(run.summary.duration)} · {ago(run.finished)}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {current ? (
            <section className="run-detail" aria-label={`Run ${current.project} · ${current.stage}`}>
              <h2>
                {current.project} · {current.stage}
              </h2>
              <OutcomeBar counts={current.summary} />
              <table className="table">
                <thead>
                  <tr>
                    <th>Playwright project</th>
                    <th>Passed</th>
                    <th>Failed</th>
                    <th>Flaky</th>
                    <th>Skipped</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.entries(current.summary.projects).map(([name, counts]) => (
                    <tr key={name}>
                      <td className="mono">{name}</td>
                      <td>{counts.passed}</td>
                      <td>{counts.failed}</td>
                      <td>{counts.flaky}</td>
                      <td>{counts.skipped}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              <h3>Failed and flaky tests</h3>
              {tests.length === 0 ? <p className="muted">All tests passed.</p> : null}
              <ul className="test-list">
                {tests.map(({ test, status }) => {
                  const id = `${status}-${test.location}-${test.project}`;
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="test-item"
                        aria-expanded={openTest === id}
                        onClick={() => setOpenTest(openTest === id ? undefined : id)}
                      >
                        <span className={status}>{status === 'failed' ? '✘' : '◐'}</span>
                        <span>{test.title}</span>
                        <span className="muted mono">
                          {test.location} · {test.project}
                        </span>
                      </button>
                      {openTest === id ? (
                        <pre className="error-details">{test.details ?? test.error}</pre>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      )}
    </div>
  );
}
