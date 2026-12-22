import { plural, type TicketDetail } from '../../api';
import { navigate } from '../../routes';
import { useSession } from '../../session';
import { useTasks } from '../../task';

/** The last step: runs the automated cases of the ticket. */
export function Verify({ detail, number }: { detail: TicketDetail; number: number }) {
  const { project, stage } = useSession();
  const tasks = useTasks();
  const automated = detail.cases.filter((testCase) => testCase.specs.length > 0);
  const specs = [...new Set(automated.flatMap((testCase) => testCase.specs.map((spec) => spec.file)))];

  const run = async () => {
    if (project && stage) {
      await tasks.start('run', project, { stage: stage.name, targets: specs }); // shows the live run
    }
  };

  return (
    <section className="panel" aria-labelledby="step-verify">
      <h2 id="step-verify">{number} Verify</h2>
      {automated.length === 0 ? (
        <p className="muted">No case of {detail.ticket.key} is automated yet.</p>
      ) : (
        <>
          <ul className="plain" aria-label="Automated cases">
            {automated.map((testCase) => (
              <li key={testCase.id}>
                {testCase.id} {testCase.title}{' '}
                {testCase.local ? (
                  <span className={`badge result ${testCase.local.status}`}>
                    {testCase.local.status} on {testCase.local.stage}
                  </span>
                ) : (
                  <span className="muted">· not run here yet</span>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="primary"
            disabled={tasks.busy || !stage || specs.length === 0}
            onClick={() => void run()}
          >
            Run {plural(specs.length, 'spec')} on {stage?.name ?? '…'}
          </button>
        </>
      )}
      <p className="muted">
        The nightly Jenkins job runs everything on test00, the acceptance stage of all team branches –{' '}
        <button type="button" className="link" onClick={() => navigate('/results')}>
          see Results
        </button>
        .
      </p>
    </section>
  );
}
