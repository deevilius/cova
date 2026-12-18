import { useEffect, useRef } from 'react';

import { duration, type LiveRun, type TaskSnapshot } from '../api';
import { navigate } from '../routes';
import { OutcomeBar, OutcomeCounts } from './Outcome';

function countsOf(run: LiveRun) {
  return run.lanes.reduce(
    (sum, lane) => ({
      passed: sum.passed + lane.passed,
      failed: sum.failed + lane.failed,
      flaky: sum.flaky + lane.flaky,
      skipped: sum.skipped + lane.skipped,
    }),
    { passed: 0, failed: 0, flaky: 0, skipped: 0 },
  );
}

const statusText = {
  running: 'running',
  done: 'finished',
  stopped: 'stopped',
  failed: 'could not run',
} as const;

/** The live view of the running (or last) task: progress per browser, running tests, failures, Playwright's log. */
export function Live({
  snapshot,
  onStop,
  onRerunFailed,
}: {
  snapshot: TaskSnapshot;
  onStop: () => void;
  onRerunFailed?: () => void;
}) {
  const { task, dashboard } = snapshot;
  const log = useRef<HTMLPreElement>(null);
  const lines = dashboard.partial ? [...dashboard.log, dashboard.partial] : dashboard.log;

  useEffect(() => {
    const element = log.current;
    if (element && typeof element.scrollTo === 'function') {
      element.scrollTo({ top: element.scrollHeight });
    }
  }, [lines.length]);

  if (!task) {
    return null;
  }
  const failures = dashboard.runs.flatMap((run) => run.failures);
  const done = task.status !== 'running';

  return (
    <section className="live" aria-label="Live run">
      <header className="live-head">
        <div>
          <h2>{task.title}</h2>
          <p className="muted">
            <span className={`status ${task.status}`}>{statusText[task.status]}</span>
            {task.endedAt ? ` · ${duration(task.endedAt - task.startedAt)}` : null}
            {task.command ? (
              <>
                {' · '}
                <code>{task.command}</code>
              </>
            ) : null}
          </p>
        </div>
        <div className="actions">
          {done ? (
            <>
              {failures.length > 0 && onRerunFailed ? (
                <button type="button" className="primary" onClick={onRerunFailed}>
                  Re-run failed
                </button>
              ) : null}
              <button type="button" className="ghost" onClick={() => navigate('/results')}>
                Results
              </button>
            </>
          ) : (
            <button type="button" className="primary danger" onClick={onStop}>
              Stop
            </button>
          )}
        </div>
      </header>

      {task.error ? <p className="error">{task.error}</p> : null}

      {dashboard.runs.map((run) => {
        const counts = countsOf(run);
        const finished = counts.passed + counts.failed + counts.flaky + counts.skipped;
        return (
          <div key={`${run.project}-${run.stage}-${run.startedAt}`} className="live-run">
            <div className="live-progress">
              <strong>
                {run.project} · {run.stage}
              </strong>
              <span className="muted">
                {finished}/{run.total || '…'} tests
                {run.retries ? ` · ${run.retries} retries` : ''}
              </span>
              <OutcomeCounts counts={counts} />
            </div>
            <div
              className="progress"
              role="progressbar"
              aria-label={`${run.project} · ${run.stage}`}
              aria-valuemin={0}
              aria-valuemax={run.total || 1}
              aria-valuenow={finished}
            >
              <OutcomeBar counts={counts} of={run.total} />
            </div>
            {run.lanes.length > 1 ? (
              <ul className="lanes">
                {run.lanes.map((lane) => (
                  <li key={lane.name}>
                    <span className="mono">{lane.name}</span>
                    <span className="muted">
                      {lane.passed + lane.failed + lane.flaky + lane.skipped}/{lane.total}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            {run.running.length > 0 ? (
              <ul className="running" aria-label="Running tests">
                {run.running.map((test) => (
                  <li key={test.id}>
                    <span className="spinner" aria-hidden="true" /> {test.title}
                    <span className="muted mono">
                      {' '}
                      {test.location} · {test.project}
                      {test.retry ? ` · retry ${test.retry}` : ''}
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        );
      })}

      {failures.length > 0 ? (
        <>
          <h3>Failed</h3>
          <ul className="test-list">
            {failures.map((failure) => (
              <li key={`${failure.location}-${failure.project}`} className="failure">
                <span className="failed">✘</span> {failure.title}
                <span className="muted mono">
                  {' '}
                  {failure.location} · {failure.project}
                </span>
                {failure.error ? <pre className="error-details">{failure.error}</pre> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}

      <h3>Output</h3>
      <pre className="log" ref={log} aria-label="Playwright output">
        {lines.length ? lines.join('\n') : 'Waiting for output…'}
      </pre>
    </section>
  );
}
