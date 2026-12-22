import { useEffect, useState } from 'react';

import { ago, api, duration, type FailedTest, type JenkinsInfo, type RunInfo, total } from '../api';
import { OutcomeBar, OutcomeCounts } from '../components/Outcome';
import { FailureAnalysis, VerdictBadge } from '../components/FailureAnalysis';
import { navigate, useSearch } from '../routes';
import { useSession } from '../session';
import { useTasks } from '../task';
import { useResults } from '../useResults';

/** Names a failed or flaky test of a run, also in the address: `/results?run=demo/test&test=…`. */
export const testId = (status: 'failed' | 'flaky', test: FailedTest) =>
  `${status}-${test.location}-${test.project}`;

/** The last run per project × stage – the selected one with its failed and flaky tests and their errors. */
export function Results() {
  const { project } = useSession();
  const search = useSearch();
  const tasks = useTasks();
  const { runs, error } = useResults(tasks.snapshot?.task?.endedAt);
  const [selected, setSelected] = useState(search.get('run') ?? undefined);
  const [openTest, setOpenTest] = useState(search.get('test') ?? undefined);
  const [notice, setNotice] = useState<string>();

  const act = async (work: () => Promise<unknown>, done: string) => {
    setNotice(undefined);
    try {
      await work();
      setNotice(done);
    } catch (failure) {
      setNotice((failure as Error).message);
    }
  };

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
              <Trend run={current} />
              <div className="actions start">
                {current.summary.failed > 0 ? (
                  <button
                    type="button"
                    className="primary"
                    disabled={tasks.busy}
                    onClick={() =>
                      void tasks.start('run', current.project, { stage: current.stage, lastFailed: true })
                    }
                  >
                    Re-run failed
                  </button>
                ) : null}
                {current.reports.serenity ? (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      void act(
                        () => api.openReport(current.project, current.stage, 'serenity'),
                        'The Serenity/JS report opens in a new browser tab.',
                      )
                    }
                  >
                    Serenity/JS report
                  </button>
                ) : null}
                {current.reports.playwright ? (
                  <button
                    type="button"
                    className="ghost"
                    onClick={() =>
                      void act(
                        () => api.openReport(current.project, current.stage, 'playwright'),
                        'The Playwright report opens in a new browser tab.',
                      )
                    }
                  >
                    Playwright report
                  </button>
                ) : null}
              </div>
              {notice ? (
                <p className="notice" role="status">
                  {notice}
                </p>
              ) : null}
              {tasks.error ? <p className="error">{tasks.error}</p> : null}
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
                  const id = testId(status, test);
                  return (
                    <li key={id}>
                      <button
                        type="button"
                        className="test-item"
                        aria-expanded={openTest === id}
                        onClick={() => setOpenTest(openTest === id ? undefined : id)}
                      >
                        <span className={status}>{status === 'failed' ? '✘' : '◐'}</span>
                        <span>
                          {test.title}{' '}
                          {status === 'failed' ? <VerdictBadge kind={test.verdict.kind} /> : null}
                        </span>
                        <span className="muted mono">
                          {test.location} · {test.project}
                        </span>
                      </button>
                      {openTest === id ? (
                        <>
                          {status === 'failed' ? <FailureAnalysis test={test} /> : null}
                          <pre className="error-details">{test.details ?? test.error}</pre>
                          <div className="actions start">
                            {test.trace ? (
                              <button
                                type="button"
                                className="mini"
                                onClick={() =>
                                  void act(
                                    () => api.openTrace(current.project, test.trace!),
                                    'The trace viewer opens in its own window.',
                                  )
                                }
                              >
                                Open trace
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="mini"
                              disabled={tasks.busy}
                              onClick={() =>
                                void tasks.start('debug', current.project, {
                                  stage: current.stage,
                                  target: `spec/${test.location}`,
                                })
                              }
                            >
                              Debug
                            </button>
                            {status === 'flaky' ? (
                              <button type="button" className="mini" onClick={() => navigate('/insights')}>
                                How unstable is it?
                              </button>
                            ) : null}
                          </div>
                        </>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </div>
      )}
      <JenkinsPanel />
    </div>
  );
}

/** The second result source: the builds of the regression job on Jenkins (Connections → Jenkins). */
export function JenkinsPanel() {
  const [jenkins, setJenkins] = useState<JenkinsInfo>();
  useEffect(() => {
    api.jenkins().then(setJenkins, (failure: Error) => setJenkins({ builds: [], error: failure.message }));
  }, []);
  if (!jenkins || (!jenkins.job && !jenkins.error)) {
    return null;
  }
  return (
    <section className="panel" aria-label="Jenkins">
      <h2>Jenkins{jenkins.job ? <span className="muted"> · {jenkins.job}</span> : null}</h2>
      {jenkins.error ? <p className="error">{jenkins.error}</p> : null}
      {jenkins.summary ? (
        <p>
          Last finished build: <span className="passed">{jenkins.summary.passed} passed</span>,{' '}
          <span className={jenkins.summary.failed ? 'failed' : 'muted'}>{jenkins.summary.failed} failed</span>
          , <span className="muted">{jenkins.summary.skipped} skipped</span>
        </p>
      ) : null}
      {jenkins.builds.length ? (
        <table className="table" aria-label="Jenkins builds">
          <tbody>
            {jenkins.builds.map((build) => (
              <tr key={build.number}>
                <td>
                  <a className="link" href={build.url} target="_blank" rel="noreferrer">
                    #{build.number}
                  </a>
                </td>
                <td
                  className={
                    build.status === 'success' ? 'passed' : build.status === 'running' ? 'muted' : 'failed'
                  }
                >
                  {build.status}
                </td>
                <td className="muted">{ago(Date.parse(build.started))}</td>
                <td className="muted">{duration(build.durationMs)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : !jenkins.error ? (
        <p className="muted">No build yet.</p>
      ) : null}
    </section>
  );
}

/** The trend of a project × stage: one cell per run (green, amber with flaky, red with failures), oldest first. */
export function Trend({ run }: { run: RunInfo }) {
  if (run.history.length < 2) {
    return null;
  }
  return (
    <div className="trend" aria-label={`Last ${run.history.length} runs`}>
      <span className="muted">Trend</span>
      {run.history.map((entry) => (
        <span
          key={entry.finished}
          className={`cell ${entry.failed ? 'failed' : entry.flaky ? 'flaky' : 'passed'}`}
          title={`${new Date(entry.finished).toLocaleString()} · ✔ ${entry.passed} ✘ ${entry.failed} ◐ ${entry.flaky} · ${duration(entry.duration)}`}
        />
      ))}
    </div>
  );
}
