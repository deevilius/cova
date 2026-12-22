import { type MyTicket, nextStep, plural } from '../api';
import { navigate } from '../routes';
import { ConnectButton } from './Failure';
import { StartPractice } from './PracticeMode';
import type { MyTicketsState } from '../useMyTickets';

/** What the button of a ticket's next step says. */
const stepLabel: Record<ReturnType<typeof nextStep>, string> = {
  Design: 'Design test cases',
  Publish: 'Publish to Octane',
  Automate: 'Choose automation',
  Verify: 'Verify results',
};

/** Opens the ticket's workspace at its next lifecycle step. */
export function NextStepButton({ ticket, className }: { ticket: MyTicket; className: string }) {
  const step = nextStep(ticket.progress);
  const label = step === 'Design' && ticket.progress.cases > 0 ? 'Review test cases' : stepLabel[step];
  return (
    <button
      type="button"
      className={className}
      aria-label={`${label}: ${ticket.key}`}
      onClick={() => navigate(`/tickets/${ticket.key}?step=${step.toLowerCase()}`)}
    >
      {label}
    </button>
  );
}

/** The tester's Jira tickets – assigned or as test lead – with their FA and how far they are along the lifecycle. */
export function MyTickets({ tickets }: { tickets: MyTicketsState }) {
  const { jira, versions, fixVersion, setFixVersion, info, error, loading } = tickets;

  return (
    <section className="panel my-tickets" aria-labelledby="my-tickets">
      <div className="title-row">
        <h2 id="my-tickets">My tickets</h2>
        {versions.length > 0 ? (
          <select
            aria-label="Fix version"
            value={fixVersion}
            onChange={(event) => setFixVersion(event.target.value)}
          >
            <option value="">All open fix versions</option>
            {versions.map((version) => (
              <option key={version.id} value={version.name}>
                {version.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {jira === 'missing' ? (
        <>
          <p className="muted">
            The tickets assigned to you or with you as test lead appear here once Jira is connected. You can
            already run tests and use the regression library.
          </p>
          <ConnectButton service="jira" className="ghost" /> <StartPractice />
        </>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {loading && !info ? <p className="muted">Asking Jira…</p> : null}
      {info?.warning ? <p className="muted">{info.warning}</p> : null}
      {info && info.tickets.length === 0 ? (
        <p className="muted">
          No open ticket assigned to you or with you in “{info.field}”
          {info.fixVersion ? ` in ${info.fixVersion}` : ''}.
        </p>
      ) : null}
      {info && info.tickets.length > 0 ? (
        <div className="table-scroll">
          <table className="table tickets" aria-label="My tickets">
            <thead>
              <tr>
                <th>Ticket</th>
                <th>Status</th>
                <th>Business requirement</th>
                <th>Test cases</th>
                <th>Next step</th>
              </tr>
            </thead>
            <tbody>
              {info.tickets.map((ticket) => (
                <tr key={ticket.key}>
                  <td>
                    <a
                      href={`/tickets/${ticket.key}`}
                      onClick={(event) => {
                        event.preventDefault();
                        navigate(`/tickets/${ticket.key}`);
                      }}
                    >
                      {ticket.key}
                    </a>{' '}
                    {ticket.summary}
                    {ticket.type ? <span className="muted"> · {ticket.type}</span> : null}
                  </td>
                  <td>{ticket.status}</td>
                  <td>
                    {ticket.requirements.length > 0 ? (
                      ticket.requirements.map((page) => (
                        <a key={page.url} href={page.url} target="_blank" rel="noopener noreferrer">
                          {page.title}
                        </a>
                      ))
                    ) : (
                      <span className="muted">{ticket.epic ? `none linked in ${ticket.epic}` : 'none'}</span>
                    )}
                  </td>
                  <td>
                    {ticket.progress.cases === 0 ? (
                      <span className="muted">none yet</span>
                    ) : (
                      [
                        plural(ticket.progress.cases, 'case'),
                        ...(ticket.progress.forOctane ? [`${ticket.progress.inOctane} in Octane`] : []),
                        `${ticket.progress.automated} automated`,
                      ].join(' · ')
                    )}
                  </td>
                  <td>
                    <NextStepButton ticket={ticket} className="ghost next-step" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
