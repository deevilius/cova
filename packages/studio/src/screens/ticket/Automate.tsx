import { plural, type TicketDetail } from '../../api';
import { navigate } from '../../routes';
import { useSession } from '../../session';
import { useSelection, useStartChat } from './hooks';
import { automationRequest } from './prompts';

/** COVA suggests which cases to automate, the tester decides, the planner plans. */
export function Automate({ detail, number }: { detail: TicketDetail; number: number }) {
  const { project } = useSession();
  const chat = useStartChat(detail.ticket.key);
  const { chosen, toggle } = useSelection(() =>
    detail.automation.filter((entry) => entry.suggested).map((entry) => entry.id),
  );
  const byId = new Map(detail.cases.map((testCase) => [testCase.id, testCase]));
  return (
    <section className="panel" aria-labelledby="step-automate">
      <h2 id="step-automate">{number} Automate a selection</h2>
      <p className="muted">
        COVA suggests cases by the{' '}
        <a
          href="/files?path=requirements/automation-criteria.md"
          onClick={(event) => {
            event.preventDefault();
            navigate(`/files?path=${encodeURIComponent('requirements/automation-criteria.md')}`);
          }}
        >
          automation criteria
        </a>{' '}
        – you decide.
      </p>
      {detail.automation.length === 0 ? (
        <p className="muted">No case to automate yet – design the cases first.</p>
      ) : (
        <>
          <table className="table" aria-label="Automation suggestions">
            <thead>
              <tr>
                <th>Automate</th>
                <th>Case</th>
                <th>Points</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {detail.automation.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Automate ${entry.id}`}
                      checked={chosen.has(entry.id)}
                      disabled={entry.excluded === 'already automated'}
                      onChange={() => toggle(entry.id)}
                    />
                  </td>
                  <td>
                    {entry.id} {byId.get(entry.id)?.title}
                    {entry.suggested ? <span className="badge ok">suggested</span> : null}
                  </td>
                  <td>{entry.score}</td>
                  <td className="muted">{entry.excluded ?? (entry.reasons.join(' · ') || '–')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            type="button"
            className="primary"
            disabled={chat.busy || chosen.size === 0 || !project}
            onClick={() =>
              void chat.start({ agent: 'plan', project, input: automationRequest(detail, [...chosen]) })
            }
          >
            {chat.busy ? 'Starting…' : `Plan the automation of ${plural(chosen.size, 'case')}`}
          </button>
        </>
      )}
      {chat.error ? <p className="error">{chat.error}</p> : null}
    </section>
  );
}
