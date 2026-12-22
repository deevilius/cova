import { useEffect, useState } from 'react';

import { api, nextStep, type TicketDetail } from '../api';
import { navigate } from '../routes';
import { Analyze } from './ticket/Analyze';
import { Automate } from './ticket/Automate';
import { Design } from './ticket/Design';
import { Publish } from './ticket/Publish';
import { TicketBranch } from './ticket/TicketBranch';
import { Verify } from './ticket/Verify';

const steps = ['Analyze', 'Design', 'Publish', 'Automate', 'Verify'] as const;

/** The key of /tickets/<key>, or undefined on /tickets. */
export function ticketKey(path: string): string | undefined {
  const key = decodeURIComponent(path.replace(/^\/tickets\/?/, '')).trim();
  return key || undefined;
}

/** One ticket along the quality lifecycle: analyze its requirement, design its cases, publish them to Octane. */
export function Ticket({ path }: { path: string }) {
  const key = ticketKey(path);
  const [detail, setDetail] = useState<TicketDetail>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) {
      return;
    }
    let current = true;
    setError(undefined);
    api.ticket(key).then(
      (result) => current && setDetail(result),
      (failure: Error) => current && setError(failure.message),
    );
    return () => {
      current = false;
    };
  }, [key, version]);

  if (!key) {
    return (
      <div className="screen">
        <h1>Ticket</h1>
        <p className="muted">
          Open a ticket from{' '}
          <button type="button" className="link" onClick={() => navigate('/')}>
            My tickets
          </button>
          .
        </p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="screen">
        <h1>{key}</h1>
        <p className="error">{error}</p>
      </div>
    );
  }
  if (!detail || detail.ticket.key !== key) {
    return (
      <div className="screen">
        <h1>{key}</h1>
        <p className="muted">Asking Jira…</p>
      </div>
    );
  }
  return <Workspace detail={detail} reload={() => setVersion((value) => value + 1)} />;
}

function Workspace({ detail, reload }: { detail: TicketDetail; reload: () => void }) {
  const { ticket } = detail;
  const next = nextStep(ticket.progress);
  const done = (step: (typeof steps)[number]) =>
    step === 'Design'
      ? ticket.progress.cases > 0
      : step === 'Publish'
        ? ticket.progress.cases > 0 && ticket.progress.inOctane === ticket.progress.cases
        : step === 'Automate'
          ? ticket.progress.automated > 0
          : false;

  return (
    <div className="screen ticket">
      <h1>
        {ticket.key} <span className="ticket-summary">{ticket.summary}</span>
      </h1>
      <p className="lead">
        {ticket.status}
        {ticket.type ? ` · ${ticket.type}` : ''}
        {ticket.fixVersions.length ? ` · ${ticket.fixVersions.join(', ')}` : ''} ·{' '}
        <a href={ticket.url} target="_blank" rel="noopener noreferrer">
          Open in Jira
        </a>
      </p>
      {detail.warning ? <p className="muted">{detail.warning}</p> : null}
      <TicketBranch ticketKey={ticket.key} />

      <ol className="lifecycle" aria-label="Lifecycle">
        {steps.map((step, index) => (
          <li
            key={step}
            className={`${done(step) ? 'done' : ''}${step === next ? ' current' : ''}`}
            aria-current={step === next ? 'step' : undefined}
          >
            <span className="lifecycle-number">{done(step) ? '✓' : index + 1}</span> {step}
          </li>
        ))}
      </ol>

      <Analyze detail={detail} />
      <Design detail={detail} reload={reload} />
      <Publish detail={detail} reload={reload} />

      <Automate detail={detail} />
      <Verify detail={detail} />
    </div>
  );
}
