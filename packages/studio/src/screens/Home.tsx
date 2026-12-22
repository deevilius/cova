import type { FailedTest, RunInfo, StageInfo } from '../api';
import { Deck, resultsPath } from '../components/Deck';
import { MyTickets } from '../components/MyTickets';
import { PracticeHint } from '../components/PracticeHint';
import { SetupHint } from '../components/SetupHint';
import { navigate } from '../routes';
import { useSession } from '../session';
import { useTasks } from '../task';
import { useMyTickets } from '../useMyTickets';
import { useResults } from '../useResults';
import { testId } from './Results';

/** Start screen: the last run and the next ticket around the core, my Jira tickets, what failed or is unstable. */
export function Home() {
  const { info, project, title, stage } = useSession();
  const tasks = useTasks();
  const tickets = useMyTickets();
  const { runs, error } = useResults(tasks.snapshot?.task?.endedAt);
  const projectRuns = (runs ?? [])
    .filter((run) => run.project === project)
    .sort((a, b) => b.finished - a.finished);
  // only the chosen stage counts: a failure on test21 says nothing about test00
  const last = projectRuns.find((run) => run.stage === stage?.name);
  const failed = last?.summary.failures.map((test) => ({ run: last, test })) ?? [];
  const unstable = projectRuns.flatMap((run) => run.summary.flakes.map((test) => ({ run, test })));

  return (
    <div className="screen home">
      <h1 className="visually-hidden">{title ?? project ?? 'No project'}</h1>
      {info.practice ? <PracticeHint /> : <SetupHint />}
      <Deck
        stage={stage}
        last={last}
        elsewhere={last ? undefined : projectRuns[0]}
        loading={runs === undefined}
        error={error}
        tickets={tickets}
      />
      <MyTickets tickets={tickets} />
      {failed.length || unstable.length ? (
        <div className="tiles">
          <TestTile title="Failed tests" status="failed" tests={failed} />
          <TestTile title="Unstable tests" status="flaky" tests={unstable} />
        </div>
      ) : null}
      {stage ? <StageFacts stage={stage} /> : null}
    </div>
  );
}

const SHOWN = 5;

function TestTile({
  title,
  status,
  tests,
}: {
  title: string;
  status: 'failed' | 'flaky';
  tests: Array<{ run: RunInfo; test: FailedTest }>;
}) {
  if (tests.length === 0) {
    return null;
  }
  return (
    <section className="tile" aria-label={title}>
      <h2>{title}</h2>
      <ul className="tile-tests">
        {tests.slice(0, SHOWN).map(({ run, test }) => (
          <li key={`${run.stage}-${testId(status, test)}`}>
            <span className={status} aria-hidden="true">
              {status === 'failed' ? '✘' : '◐'}
            </span>
            <span className="tile-test">
              {test.title}
              <span className="muted">
                {run.stage} · {test.project}
              </span>
            </span>
            <button
              type="button"
              className="link"
              aria-label={`Show error: ${test.title}`}
              onClick={() => navigate(resultsPath(run, testId(status, test)))}
            >
              Show error
            </button>
          </li>
        ))}
      </ul>
      {tests.length > SHOWN ? <p className="muted">and {tests.length - SHOWN} more in Results</p> : null}
    </section>
  );
}

/** Addresses and roles of the stage – folded, most people need them only when something is wrong. */
function StageFacts({ stage }: { stage: StageInfo }) {
  return (
    <details className="panel stage-facts">
      <summary>
        Stage {stage.name}
        {stage.production ? <span className="badge danger">production</span> : null}
        {stage.placeholder ? <span className="badge warn">placeholder address</span> : null}
      </summary>
      <dl className="facts">
        <dt>Base URL</dt>
        <dd className="mono">{stage.baseUrl}</dd>
        <dt>Roles</dt>
        <dd>{stage.roles.length ? stage.roles.join(', ') : '–'}</dd>
        <dt>AI agents</dt>
        <dd>{stage.ai}</dd>
        {stage.onlyTags.length ? (
          <>
            <dt>Only tags</dt>
            <dd>{stage.onlyTags.join(', ')}</dd>
          </>
        ) : null}
      </dl>
    </details>
  );
}
