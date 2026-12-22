import type { TicketDetail } from '../../api';
import { useStartChat } from './hooks';

/** Step 1: the analyst checks the business requirement – or the ticket when there is none. */
export function Analyze({ detail }: { detail: TicketDetail }) {
  const { ticket } = detail;
  const chat = useStartChat(detail.ticket.key);
  return (
    <section className="panel" aria-labelledby="step-analyze">
      <h2 id="step-analyze">1 Analyze the requirement</h2>
      {ticket.requirements.length > 0 ? (
        <>
          <p className="muted">
            The business requirement (FA) of {ticket.epic}. The analyst checks it against the criteria catalog
            and drafts one comment with questions to the author – it is posted in Confluence only after your
            OK.
          </p>
          <ul className="plain">
            {ticket.requirements.map((page) => (
              <li key={page.url}>
                <a href={page.url} target="_blank" rel="noopener noreferrer">
                  {page.title}
                </a>{' '}
                <button
                  type="button"
                  className="ghost"
                  disabled={chat.busy}
                  onClick={() => void chat.start({ agent: 'check', input: page.url })}
                >
                  Check with the analyst
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="muted">
            {ticket.epic
              ? `No Confluence page is linked to the epic ${ticket.epic}.`
              : 'This ticket belongs to no epic, so it has no business requirement (FA) – e.g. a bug fix.'}{' '}
            The analyst checks the ticket itself and drafts a comment with questions – it is posted in Jira
            only after your OK.
          </p>
          <button
            type="button"
            className="ghost"
            disabled={chat.busy}
            onClick={() => void chat.start({ agent: 'check', input: ticket.key })}
          >
            Check the ticket with the analyst
          </button>
        </>
      )}
      {detail.description.trim() ? (
        <details>
          <summary>Description in Jira</summary>
          <pre className="ticket-description">{detail.description}</pre>
        </details>
      ) : null}
      {chat.error ? <p className="error">{chat.error}</p> : null}
    </section>
  );
}
