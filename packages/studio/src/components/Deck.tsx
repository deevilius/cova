import { ago, duration, type MyTicket, nextStep, plural, type RunInfo, type StageInfo, total } from '../api';
import { navigate } from '../routes';
import { useTasks } from '../task';
import type { MyTicketsState } from '../useMyTickets';
import { Core, type CoreState } from './Core';
import { NextStepButton } from './MyTickets';
import { OutcomeBar, OutcomeCounts } from './Outcome';

/** The state of the core, the number in it and the line below it. */
function readingOf(last: RunInfo | undefined): {
  state: CoreState;
  value: number;
  word: string;
  caption: string;
} {
  if (!last) {
    return { state: 'idle', value: 0, word: 'runs', caption: 'Ready for the first run' };
  }
  const { passed, failed, flaky } = last.summary;
  if (failed > 0) {
    return { state: 'failed', value: failed, word: 'failed', caption: 'Attention needed' };
  }
  if (flaky > 0) {
    return { state: 'flaky', value: flaky, word: 'flaky', caption: 'Check advised' };
  }
  return { state: 'passed', value: passed, word: 'passed', caption: 'All systems go' };
}

/** The results screen with this run open, optionally with one of its tests. */
export function resultsPath(run: RunInfo, test?: string): string {
  return `/results?${new URLSearchParams({ run: `${run.project}/${run.stage}`, ...(test ? { test } : {}) })}`;
}

/** The top of Home: the core with the outcome of the last run, wired to the last run and the next ticket. */
export function Deck({
  stage,
  last,
  elsewhere,
  loading,
  error,
  tickets,
}: {
  stage: StageInfo | undefined;
  /** The last run on the chosen stage. */
  last: RunInfo | undefined;
  /** Without one: the last run of the project on another stage. */
  elsewhere: RunInfo | undefined;
  loading: boolean;
  error: string | undefined;
  tickets: MyTicketsState;
}) {
  const { busy } = useTasks();
  const { state, value, word, caption } = readingOf(last);
  const unknown = !last && (loading || error !== undefined);

  return (
    <section
      className={`deck core-${state}${stage?.production ? ' core-production' : ''}`}
      aria-label="Overview"
    >
      <section className="deck-tile" aria-labelledby="last-run">
        <h2 id="last-run">Last run{stage ? ` · ${stage.name}` : ''}</h2>
        {error ? <p>{error}</p> : null}
        {loading && !error ? <p className="deck-meta">Loading…</p> : null}
        {last ? (
          <>
            <p className="deck-counts">
              <OutcomeCounts counts={last.summary} />
            </p>
            <OutcomeBar counts={last.summary} />
            <p className="deck-meta">
              {plural(total(last.summary), 'test')} · {duration(last.summary.duration)} · {ago(last.finished)}
            </p>
            <button type="button" className="deck-button" onClick={() => navigate(resultsPath(last))}>
              {last.summary.failed > 0 ? `See the ${plural(last.summary.failed, 'failure')}` : 'Open results'}
            </button>
          </>
        ) : null}
        {!last && !unknown ? (
          <>
            <p className="deck-title">No run yet</p>
            {elsewhere ? (
              <>
                <p className="deck-meta">
                  The last run of this project was on {elsewhere.stage}, {ago(elsewhere.finished)}.
                </p>
                <button
                  type="button"
                  className="deck-button"
                  onClick={() => navigate(resultsPath(elsewhere))}
                >
                  Results of {elsewhere.stage}
                </button>
              </>
            ) : (
              <p className="deck-meta">The result of your first run appears here.</p>
            )}
          </>
        ) : null}
      </section>

      <div className="deck-core">
        <Core wired>
          <p role="status">
            {unknown ? (
              <span>…</span>
            ) : (
              <>
                <strong>{value}</strong> <span>{word}</span>
              </>
            )}
          </p>
        </Core>
        <p className="core-caption">{busy ? 'Tests are running' : unknown ? 'Reading results' : caption}</p>
        <button type="button" className="primary" onClick={() => navigate('/run')}>
          {busy ? 'Watch the run' : `Run tests${stage ? ` on ${stage.name}` : ''}`}
        </button>
      </div>

      <section className="deck-tile" aria-labelledby="next-ticket">
        <h2 id="next-ticket">Next ticket</h2>
        <NextTicket tickets={tickets} />
      </section>
    </section>
  );
}

function NextTicket({ tickets: { jira, info, error } }: { tickets: MyTicketsState }) {
  if (jira === 'missing') {
    return (
      <>
        <p className="deck-title">Connect Jira</p>
        <p className="deck-meta">Then your next ticket and its next step appear here.</p>
        <button type="button" className="deck-button" onClick={() => navigate('/connections')}>
          Set up Jira
        </button>
      </>
    );
  }
  if (!info) {
    return <p className="deck-meta">{error ? 'Jira did not answer, see My tickets.' : 'Asking Jira…'}</p>;
  }
  // the first ticket that still needs work before its results are verified
  const ticket = info.tickets.find(({ progress }) => nextStep(progress) !== 'Verify') ?? info.tickets[0];
  if (!ticket) {
    return <p className="deck-title">No open ticket</p>;
  }
  return (
    <>
      <p className="deck-ticket">
        {ticket.key} {ticket.summary}
      </p>
      <Lifecycle ticket={ticket} />
      <p className="deck-meta">{progressOf(ticket)}</p>
      <NextStepButton ticket={ticket} className="deck-button" />
    </>
  );
}

function Lifecycle({ ticket: { progress } }: { ticket: MyTicket }) {
  const steps = (['Design', 'Publish', 'Automate', 'Verify'] as const).filter(
    // a project without Octane has nothing to publish
    (step) => step !== 'Publish' || progress.cases === 0 || progress.forOctane > 0,
  );
  const current = steps.indexOf(nextStep(progress));
  return (
    <ol className="deck-steps" aria-label="Lifecycle of the ticket">
      {steps.map((step, index) => (
        <li
          key={step}
          className={index < current ? 'done' : index === current ? 'current' : undefined}
          aria-current={index === current ? 'step' : undefined}
        >
          {step}
        </li>
      ))}
    </ol>
  );
}

function progressOf({ progress }: MyTicket): string {
  switch (nextStep(progress)) {
    case 'Design':
      return progress.cases === 0
        ? 'No test cases yet'
        : `${progress.drafts} of ${plural(progress.cases, 'test case')} not reviewed yet`;
    case 'Publish':
      return `${progress.forOctane - progress.inOctane} of ${plural(progress.forOctane, 'test case')} not in Octane yet`;
    case 'Automate':
      return `${plural(progress.cases, 'test case')}, none automated yet`;
    case 'Verify':
      return `${progress.automated} of ${plural(progress.cases, 'test case')} automated`;
  }
}
