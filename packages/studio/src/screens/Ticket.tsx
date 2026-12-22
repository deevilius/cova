import { useEffect, useState } from 'react';

import { api, nextStep, type TicketDetail } from '../api';
import { Failure } from '../components/Failure';
import { navigate, useSearch } from '../routes';
import { useSession } from '../session';
import { Analyze } from './ticket/Analyze';
import { Automate } from './ticket/Automate';
import { Design } from './ticket/Design';
import { Publish } from './ticket/Publish';
import { TicketBranch } from './ticket/TicketBranch';
import { Verify } from './ticket/Verify';

const allSteps = ['Analyze', 'Design', 'Publish', 'Automate', 'Verify'] as const;
type Step = (typeof allSteps)[number];

/** The key of /tickets/<key>, or undefined on /tickets. */
export function ticketKey(path: string): string | undefined {
  const key = decodeURIComponent(path.replace(/^\/tickets\/?/, '')).trim();
  return key || undefined;
}

/** One ticket along the quality lifecycle: analyze its requirement, design its cases, publish them to Octane. */
export function Ticket({ path }: { path: string }) {
  const key = ticketKey(path);
  const [detail, setDetail] = useState<TicketDetail>();
  const [error, setError] = useState<Error>();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) {
      return;
    }
    let current = true;
    setError(undefined);
    api.ticket(key).then(
      (result) => current && setDetail(result),
      (failure: Error) => current && setError(failure),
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
        <Failure error={error} />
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

/** `?step=publish` – the button of a next step on Home – scrolls to that step. */
function useStepInView(): void {
  const step = useSearch().get('step');
  useEffect(() => {
    if (step && allSteps.some((candidate) => candidate.toLowerCase() === step)) {
      document.getElementById(`step-${step}`)?.closest('section')?.scrollIntoView?.({ block: 'start' });
    }
  }, [step]);
}

function Workspace({ detail, reload }: { detail: TicketDetail; reload: () => void }) {
  const { ticket } = detail;
  useStepInView();
  const { info, project } = useSession();
  // without cases yet, the chosen project decides – that is where the new cases go
  const octane = detail.cases.length
    ? detail.cases.some((testCase) => testCase.usesOctane)
    : info.projects.find((candidate) => candidate.name === project)?.octane !== false;
  const steps = allSteps.filter((step) => step !== 'Publish' || octane);
  const numberOf = (step: Step) => steps.indexOf(step) + 1;
  const next = nextStep(ticket.progress);
  const done = (step: Step) =>
    step === 'Analyze'
      ? detail.clarified
      : step === 'Design'
        ? ticket.progress.cases > 0 && ticket.progress.drafts === 0
        : step === 'Publish'
          ? ticket.progress.forOctane > 0 &&
            ticket.progress.inOctane === ticket.progress.forOctane &&
            !detail.cases.some((testCase) => testCase.usesOctane && testCase.drift)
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
      {octane ? <Publish detail={detail} number={numberOf('Publish')} reload={reload} /> : null}

      <Automate detail={detail} number={numberOf('Automate')} />
      <Verify detail={detail} number={numberOf('Verify')} />
    </div>
  );
}
