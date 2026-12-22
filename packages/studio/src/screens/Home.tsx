import { ago, duration, total } from '../api';
import { Hero } from '../components/Hero';
import { MyTickets } from '../components/MyTickets';
import { OutcomeBar, OutcomeCounts } from '../components/Outcome';
import { Welcome } from '../components/Welcome';
import { navigate } from '../routes';
import { useSession } from '../session';
import { useTasks } from '../task';
import { useResults } from '../useResults';

/** Start screen: my Jira tickets along the lifecycle, the project and stage of the session and its last run. */
export function Home() {
  const { info, project, title, stage } = useSession();
  const tasks = useTasks();
  const { runs, error } = useResults(tasks.snapshot?.task?.endedAt);
  const description = info.projects.find((p) => p.name === project)?.description;
  const projectRuns = (runs ?? []).filter((run) => run.project === project);
  const last = projectRuns.find((run) => run.stage === stage?.name) ?? projectRuns[0];
  const unstable = projectRuns.flatMap((run) => run.summary.flakes.map((test) => ({ run, test })));

  return (
    <div className="screen">
      <Hero project={title ?? project} description={description} stage={stage} last={last} />

      <MyTickets />

      <Welcome project={project} stage={stage?.name} />

      <div className="tiles">
        <section className="tile" aria-labelledby="last-run">
          <h2 id="last-run">Last run</h2>
          {error ? <p className="error">{error}</p> : null}
          {runs === undefined && !error ? <p className="muted">Loading…</p> : null}
          {runs && !last ? <p className="muted">No run yet in this project.</p> : null}
          {last ? (
            <>
              <p className="big">
                <OutcomeCounts counts={last.summary} />
              </p>
              <OutcomeBar counts={last.summary} />
              <p className="muted">
                {total(last.summary)} tests · {duration(last.summary.duration)} · stage {last.stage} ·{' '}
                {ago(last.finished)}
              </p>
              <button type="button" className="link" onClick={() => navigate('/results')}>
                Open results →
              </button>
            </>
          ) : null}
        </section>

        <section className="tile" aria-labelledby="stage">
          <h2 id="stage">Stage</h2>
          {stage ? (
            <dl className="facts">
              <dt>Name</dt>
              <dd>
                {stage.name}
                {stage.production ? <span className="badge danger">production</span> : null}
              </dd>
              <dt>Base URL</dt>
              <dd className="mono">
                {stage.baseUrl}
                {stage.placeholder ? <span className="badge warn">placeholder</span> : null}
              </dd>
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
          ) : (
            <p className="muted">Loading…</p>
          )}
        </section>

        <section className="tile" aria-labelledby="unstable">
          <h2 id="unstable">Unstable tests</h2>
          {unstable.length === 0 ? (
            <p className="muted">No flaky test in the last runs.</p>
          ) : (
            <ul className="plain">
              {unstable.slice(0, 5).map(({ run, test }) => (
                <li key={`${run.stage}-${test.location}-${test.project}`}>
                  <span className="flaky">◐</span> {test.title}{' '}
                  <span className="muted">
                    · {run.stage} · {test.project}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
