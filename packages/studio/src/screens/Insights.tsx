import { type ReactNode, useCallback, useEffect, useState } from 'react';

import { useAction } from '../action';
import { ago, api, type Insights as InsightsInfo, plural } from '../api';
import { DocTopic } from '../components/DocTopic';
import { navigate, useSearch } from '../routes';
import { useSession } from '../session';

const percent = (part: number, of: number) => (of === 0 ? '–' : `${Math.round((part / of) * 100)} %`);

const OUTCOMES: Record<string, [string, string]> = {
  p: ['passed', 'passed'],
  l: ['flaky', 'flaky'],
  f: ['failed', 'failed'],
  e: ['skipped', 'the stage was not available'],
};

const nameOf = (test: string) => test.slice(test.indexOf('#') + 1);
const fileOf = (test: string) => test.slice(0, test.indexOf('#'));

/** How good the regression of the project is: its numbers, unstable tests and what the library needs. */
export function Insights() {
  const { project, title } = useSession();
  const [info, setInfo] = useState<InsightsInfo>();
  const [error, setError] = useState<string>();

  const load = useCallback(async () => {
    if (!project) {
      return;
    }
    try {
      setInfo(await api.insights(project));
      setError(undefined);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, [project]);
  useEffect(() => {
    setInfo(undefined);
    void load();
  }, [load]);

  return (
    <div className="screen">
      <h1>Insights</h1>
      <p className="lead">
        {title} · what the regression covers, which tests are unstable and what the library needs. More:{' '}
        <DocTopic topic="insights" />
      </p>
      {error ? <p className="error">{error}</p> : null}
      {!info && !error ? <p className="muted">Loading…</p> : null}
      {info && project ? (
        <>
          <Metrics info={info} />
          <Unstable project={project} info={info} onChange={setInfo} />
          <Care info={info} />
        </>
      ) : null}
    </div>
  );
}

function Metric({ value, name, detail }: { value: string; name: string; detail: string }) {
  return (
    <div className="metric">
      <dt>{name}</dt>
      <dd>
        <strong>{value}</strong>
        <span className="muted">{detail}</span>
      </dd>
    </div>
  );
}

function Metrics({ info: { metrics, domains } }: { info: InsightsInfo }) {
  return (
    <section className="panel" aria-label="Metrics">
      <h2>At a glance</h2>
      <dl className="metrics">
        <Metric
          name="Automated"
          value={percent(metrics.automated, metrics.cases)}
          detail={`${metrics.automated} of ${plural(metrics.cases, 'reviewed case')}`}
        />
        <Metric
          name="Capabilities with a case"
          value={percent(metrics.covered, metrics.capabilities)}
          detail={`${metrics.covered} of ${metrics.capabilities}`}
        />
        <Metric
          name="Unstable tests"
          value={percent(metrics.unstable, metrics.tests)}
          detail={`${metrics.unstable} of ${plural(metrics.tests, 'test')} run on this computer`}
        />
        <Metric name="In the regression" value={String(metrics.regression)} detail="cases" />
      </dl>
      {domains.length > 0 ? (
        <table className="table">
          <thead>
            <tr>
              <th>Domain</th>
              <th>Cases</th>
              <th>Automated</th>
              <th>Capabilities with a case</th>
            </tr>
          </thead>
          <tbody>
            {domains.map((domain) => (
              <tr key={domain.name}>
                <td>{domain.title}</td>
                <td>{domain.cases}</td>
                <td>
                  {domain.automated} ({percent(domain.automated, domain.cases)})
                </td>
                <td>
                  {domain.covered} of {domain.capabilities}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}

/** One cell per run of a test, oldest first. */
function Outcomes({ outcomes }: { outcomes: string }) {
  const count = (letter: string) => [...outcomes].filter((outcome) => outcome === letter).length;
  return (
    <span
      className="trend"
      role="img"
      aria-label={`${plural(outcomes.length, 'run')}: ${count('p')} passed, ${count('l')} flaky, ${count('f')} failed`}
    >
      {[...outcomes].map((outcome, index) => (
        <span
          key={index}
          className={`cell ${OUTCOMES[outcome]?.[0] ?? 'skipped'}`}
          title={OUTCOMES[outcome]?.[1]}
        />
      ))}
    </span>
  );
}

function Unstable({
  project,
  info,
  onChange,
}: {
  project: string;
  info: InsightsInfo;
  onChange: (info: InsightsInfo) => void;
}) {
  const wanted = useSearch().get('quarantine') ?? undefined;
  const [asking, setAsking] = useState(wanted);
  const { busy, error, run } = useAction();
  const today = new Date().toISOString().slice(0, 10);
  const entryOf = (test: string) => info.quarantine.find((entry) => entry.test === test);
  const release = (test: string) =>
    run(async () => onChange(await api.quarantine(project, { test, release: true })));

  return (
    <section className="panel" aria-label="Unstable tests">
      <h2>Unstable tests</h2>
      <p className="muted">
        Tests that passed only on a retry, or went back and forth between passed and failed, in their last
        runs on this computer. A test in quarantine is not run until its date.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {info.unstable.length === 0 ? <p>No unstable test. Runs of the last 90 days count.</p> : null}
      <ul className="plain-list">
        {info.unstable.map((test) => (
          <li key={`${test.stage}/${test.test}`}>
            <div className="title-row">
              <div>
                <strong>{nameOf(test.test)}</strong>
                <div className="muted mono">
                  {fileOf(test.test)} · {test.stage}
                </div>
                <Outcomes outcomes={test.outcomes} />{' '}
                <span className="muted">
                  unstable in {Math.round(test.rate * 100)} % of the runs · last run {ago(test.last)}
                </span>
              </div>
              {entryOf(test.test) ? (
                <span className="badge warn">in quarantine</span>
              ) : (
                <button
                  type="button"
                  className="ghost"
                  aria-expanded={asking === test.test}
                  onClick={() => setAsking(asking === test.test ? undefined : test.test)}
                >
                  Quarantine …
                </button>
              )}
            </div>
            {asking === test.test && !entryOf(test.test) ? (
              <QuarantineForm
                busy={busy}
                onCancel={() => setAsking(undefined)}
                onSubmit={(values) =>
                  void run(async () => {
                    onChange(await api.quarantine(project, { test: test.test, ...values }));
                    setAsking(undefined);
                  })
                }
              />
            ) : null}
          </li>
        ))}
      </ul>
      {info.quarantine.length > 0 ? (
        <>
          <h3>In quarantine</h3>
          <ul className="plain-list">
            {info.quarantine.map((entry) => (
              <li key={entry.test} className="title-row">
                <div>
                  <strong>{nameOf(entry.test)}</strong>
                  <div className="muted mono">{fileOf(entry.test)}</div>
                  <div>
                    {entry.reason}
                    {entry.jira ? ` · ${entry.jira}` : ''} ·{' '}
                    {entry.until < today ? (
                      <span className="failed">ended on {entry.until}, the test runs again</span>
                    ) : (
                      <span className="muted">until {entry.until}</span>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  className="ghost"
                  disabled={busy}
                  onClick={() => void release(entry.test)}
                >
                  Run it again
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </section>
  );
}

function QuarantineForm({
  busy,
  onSubmit,
  onCancel,
}: {
  busy: boolean;
  onSubmit: (values: { reason: string; days: number; jira?: string }) => void;
  onCancel: () => void;
}) {
  const [reason, setReason] = useState('');
  const [days, setDays] = useState(14);
  const [jira, setJira] = useState('');
  return (
    <form
      className="quarantine-form"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit({ reason, days, ...(jira.trim() ? { jira: jira.trim().toUpperCase() } : {}) });
      }}
    >
      <label className="field">
        Why is it unstable?
        <input value={reason} required onChange={(event) => setReason(event.target.value)} />
      </label>
      <label className="field">
        For how long?
        <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
          <option value={7}>1 week</option>
          <option value={14}>2 weeks</option>
          <option value={30}>30 days</option>
        </select>
      </label>
      <label className="field">
        Ticket that repairs it (optional)
        <input value={jira} placeholder="SHOP-123" onChange={(event) => setJira(event.target.value)} />
      </label>
      <div className="actions start">
        <button type="submit" className="primary" disabled={busy || !reason.trim()}>
          Take it out of the runs
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function CaseLink({ id, title }: { id: string; title: string }) {
  const path = `/library?case=${id}`;
  return (
    <a
      className="link"
      href={path}
      onClick={(event) => {
        event.preventDefault();
        navigate(path);
      }}
    >
      <span className="mono">{id}</span> {title}
    </a>
  );
}

/** One kind of work: folded, with its number; open when there is something to do and the list is short. */
function CareList({
  title,
  count,
  hint,
  children,
}: {
  title: string;
  count: number;
  hint: string;
  children: ReactNode;
}) {
  return count === 0 ? (
    <p>
      <span className="passed">✔</span> {title}: none
    </p>
  ) : (
    <details open={count <= 5}>
      <summary>
        {title} <span className="badge warn">{count}</span>
      </summary>
      <p className="muted">{hint}</p>
      <ul>{children}</ul>
    </details>
  );
}

function Care({ info: { care } }: { info: InsightsInfo }) {
  return (
    <section className="panel" aria-label="Library care">
      <h2>What the library needs</h2>
      <CareList
        title="Possible duplicates"
        count={care.duplicates.length}
        hint="They share most of their words. Merge them, or make the difference clear in the title."
      >
        {care.duplicates.map(({ first, second, similarity }) => (
          <li key={`${first.id}-${second.id}`}>
            <CaseLink {...first} /> and <CaseLink {...second} />{' '}
            <span className="muted">{Math.round(similarity * 100)} % the same</span>
          </li>
        ))}
      </CareList>
      <CareList
        title="Not changed for more than a year"
        count={care.outdated.length}
        hint="Read them again: does the application still work like this?"
      >
        {care.outdated.map(({ days, ...testCase }) => (
          <li key={testCase.id}>
            <CaseLink {...testCase} /> <span className="muted">{Math.floor(days / 30)} months</span>
          </li>
        ))}
      </CareList>
      <CareList
        title="Automated, but without a result"
        count={care.unexecuted.length}
        hint="Their tests have not run on this computer. What Jenkins ran is in Octane."
      >
        {care.unexecuted.map((testCase) => (
          <li key={testCase.id}>
            <CaseLink {...testCase} />
          </li>
        ))}
      </CareList>
      <CareList
        title="Capabilities without a reviewed case"
        count={care.uncovered.length}
        hint="Nobody tests them yet, or their cases are still drafts."
      >
        {care.uncovered.map(({ capability, title, domain }) => (
          <li key={capability}>
            {title} <span className="muted">{domain}</span>
          </li>
        ))}
      </CareList>
    </section>
  );
}
