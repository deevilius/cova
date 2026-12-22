import type { ReactNode } from 'react';

import { useAction } from '../action';
import { syncApi } from '../api';
import { Core } from '../components/Core';
import { StartPractice } from '../components/PracticeMode';
import { docPath } from '../docs/paths';
import { navigate } from '../routes';
import { useSession } from '../session';
import { type FirstStep, useFirstSteps } from '../useFirstSteps';

const docLinks = [
  { text: 'Quick start', slug: 'guide/quick-start', about: 'Your first green test in 5 minutes' },
  { text: 'COVA Studio guide', slug: 'guide/studio', about: 'What each screen does' },
  { text: 'CLI', slug: 'cli', about: 'Every cova command' },
  { text: 'Changelog', slug: 'changelog', about: 'What is new' },
];

/** Getting started: what COVA is, the first steps with their real state, and where to read more. */
export function Start() {
  const { info } = useSession();
  const steps = useFirstSteps();
  const { busy, error, run } = useAction();
  const done = steps.filter((step) => step.done).length;
  const ready = done === steps.length;
  const next = steps.find((step) => step.done === false)?.id;
  const step = (id: FirstStep['id']) => steps.find((candidate) => candidate.id === id)!;
  const kind = (id: FirstStep['id']) => (id === next ? 'primary' : 'ghost');

  return (
    <div className="screen">
      <section className={`deck start-hero core-${ready ? 'passed' : 'idle'}`} aria-label="Welcome">
        <div className="start-text">
          <p className="core-caption">COVA · Comdirect Validation Engine</p>
          <h1>Welcome to COVA Studio</h1>
          <p>
            Run tests, review results and manage quality for your project.{' '}
            {ready ? 'All systems go: you are ready.' : 'Three steps and you are ready.'}
          </p>
        </div>
        <Core progress={done / steps.length}>
          <p>
            <strong>
              {done} of {steps.length}
            </strong>{' '}
            <span>done</span>
          </p>
        </Core>
      </section>

      <div className="start-columns">
        <section className="panel" aria-labelledby="first-steps">
          <h2 id="first-steps">First steps</h2>
          <ol className="first-steps">
            <Step
              number={1}
              step={step('sync')}
              title="Keep my work safe"
              about="Do you use Git yourself? If not, Studio saves your work and uploads it, without Git commands."
            >
              <button
                type="button"
                className={kind('sync')}
                disabled={busy}
                onClick={() => void run(() => syncApi.act('enable'))}
              >
                Keep my work synced
              </button>
              <button
                type="button"
                className="ghost"
                disabled={busy}
                onClick={() => void run(() => syncApi.act('disable'))}
              >
                I use Git myself
              </button>
            </Step>
            <Step
              number={2}
              step={step('setup')}
              title="Check setup"
              about="Studio looks for missing programs and settings and shows how to fix them."
            >
              <button type="button" className={kind('setup')} onClick={() => navigate('/setup')}>
                Check setup
              </button>
            </Step>
            <Step
              number={3}
              step={step('connections')}
              title="Set up connections"
              about="Jira, Octane, Jenkins and Confluence. Jira brings your tickets to the start page."
            >
              <button type="button" className={kind('connections')} onClick={() => navigate('/connections')}>
                Connections
              </button>
            </Step>
          </ol>
          {error ? <p className="error">{error}</p> : null}
        </section>

        {info.practice ? null : (
          <section className="panel" aria-labelledby="practise">
            <h2 id="practise">Practise first</h2>
            <p>
              Try the whole way from a ticket to an automated test with invented data. Jira, Confluence,
              Octane and Jenkins are simulated, so nothing real is touched.
            </p>
            <StartPractice />
          </section>
        )}

        <section className="panel" aria-labelledby="read-more">
          <h2 id="read-more">Read more</h2>
          <nav className="start-links" aria-label="Documentation">
            {docLinks.map((link) => (
              <a
                key={link.slug}
                href={docPath(link.slug)}
                onClick={(event) => {
                  event.preventDefault();
                  navigate(docPath(link.slug));
                }}
              >
                <strong>{link.text}</strong> <span className="muted">{link.about}</span>
              </a>
            ))}
          </nav>
        </section>
      </div>
    </div>
  );
}

function Step({
  number,
  step,
  title,
  about,
  children,
}: {
  number: number;
  step: FirstStep;
  title: string;
  about: string;
  /** What to do while the step is open. */
  children: ReactNode;
}) {
  return (
    <li className={step.done ? 'done' : undefined}>
      <span
        className="step-mark"
        role="img"
        aria-label={step.done ? 'done' : step.done === false ? 'open' : 'checking'}
      >
        {step.done ? '✓' : number}
      </span>
      <div className="step-text">
        <strong>{title}</strong> <span className="step-state">{step.state}</span>
        <p className="muted">{about}</p>
      </div>
      {step.done === false ? <div className="actions">{children}</div> : null}
    </li>
  );
}
