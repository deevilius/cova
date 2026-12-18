import { type ReactNode, useEffect, useState } from 'react';

import { api, type ConnectionsInfo, type DoctorReport, plural } from '../api';
import { docPath } from '../docs/content';
import { navigate } from '../routes';

const docLinks = [
  { text: 'Quick start', slug: 'guide/quick-start' },
  { text: 'COVA Studio guide', slug: 'guide/studio' },
  { text: 'CLI', slug: 'cli' },
  { text: 'Changelog', slug: 'changelog' },
];

type Loaded<T> = { value?: T; error?: string };

/** The setup checks take a few seconds – run them once per project and stage while Studio is open. */
const doctorRuns = new Map<string, Promise<DoctorReport>>();

function setupReport(project: string, stage: string | undefined): Promise<DoctorReport> {
  const key = `${project}\u0000${stage ?? ''}`;
  let run = doctorRuns.get(key);
  if (!run) {
    run = api.doctor(project, stage, true);
    doctorRuns.set(key, run);
    run.catch(() => doctorRuns.delete(key));
  }
  return run;
}

/** Forgets the cached setup checks – for tests. */
export function forgetSetupChecks(): void {
  doctorRuns.clear();
}

function useLoaded<T>(load: (() => Promise<T>) | undefined, deps: unknown[]): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({});
  useEffect(() => {
    if (!load) {
      return;
    }
    let live = true;
    setState({});
    load().then(
      (value) => live && setState({ value }),
      (failure: Error) => live && setState({ error: failure.message }),
    );
    return () => {
      live = false;
    };
  }, deps);
  return state;
}

function Step({
  done,
  title,
  children,
  action,
  to,
}: {
  done: boolean | undefined;
  title: string;
  children: ReactNode;
  action: string;
  to: string;
}) {
  return (
    <li className={`step${done ? ' done' : ''}`}>
      <span className="step-mark" aria-label={done ? 'done' : done === false ? 'open' : 'checking'}>
        {done ? '✔' : done === false ? '○' : '…'}
      </span>
      <div>
        <strong>{title}</strong> <span className="muted">{children}</span>{' '}
        {done ? null : (
          <button type="button" className="link" onClick={() => navigate(to)}>
            {action} →
          </button>
        )}
      </div>
    </li>
  );
}

/** The greeting on Home: what Studio is, where the docs are and the first steps with their real state. */
export function Welcome({ project, stage }: { project: string | undefined; stage: string | undefined }) {
  const setup = useLoaded(project ? () => setupReport(project, stage) : undefined, [project, stage]);
  const connections = useLoaded<ConnectionsInfo>(() => api.connections(), []);

  const problems = setup.value?.problems ?? 0;
  const warnings = setup.value?.warnings ?? 0;
  const services = connections.value?.services ?? [];
  const configured = services.filter((service) => service.configured).length;

  return (
    <section className="welcome" aria-labelledby="welcome">
      <div className="welcome-text">
        <h2 id="welcome">Welcome to COVA Studio</h2>
        <p>
          Run tests, review results and manage quality for your project. New here? Start with the{' '}
          <a
            href={docPath('guide/quick-start')}
            onClick={(event) => {
              event.preventDefault();
              navigate(docPath('guide/quick-start'));
            }}
          >
            quick start
          </a>
          .
        </p>
        <nav className="welcome-links" aria-label="Documentation">
          {docLinks.map((link) => (
            <a
              key={link.slug}
              href={docPath(link.slug)}
              onClick={(event) => {
                event.preventDefault();
                navigate(docPath(link.slug));
              }}
            >
              {link.text}
            </a>
          ))}
        </nav>
      </div>
      <div className="welcome-steps">
        <h3>First steps</h3>
        <ul className="plain">
          <Step
            done={setup.value ? problems === 0 : setup.error ? false : undefined}
            title="Check setup"
            action="Check setup"
            to="/setup"
          >
            {setup.error
              ? `could not check: ${setup.error}`
              : !setup.value
                ? 'checking…'
                : problems
                  ? plural(problems, 'problem')
                  : warnings
                    ? `no problems, ${plural(warnings, 'warning')}`
                    : 'all checks passed'}
          </Step>
          <Step
            done={
              connections.value
                ? services.length > 0 && configured === services.length
                : connections.error
                  ? false
                  : undefined
            }
            title="Set up connections"
            action="Connections"
            to="/connections"
          >
            {connections.error
              ? `could not read: ${connections.error}`
              : !connections.value
                ? 'reading…'
                : `${configured} of ${services.length} configured`}
          </Step>
        </ul>
      </div>
    </section>
  );
}
