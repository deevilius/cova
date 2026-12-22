import { useState } from 'react';

import { api, type DoctorCheck, type DoctorReport } from '../api';
import { DocTopic } from '../components/DocTopic';
import { useSession } from '../session';
import { forgetSetupChecks } from '../useFirstSteps';

const icons = { ok: '✔', warn: '!', fail: '✘' } as const;

function Check({ check }: { check: DoctorCheck }) {
  return (
    <li className={`check-item ${check.status}`}>
      <span className="check-icon" aria-label={check.status}>
        {icons[check.status]}
      </span>
      <div>
        <div>
          {check.message}
          {check.detail ? <span className="muted"> ({check.detail})</span> : null}
        </div>
        {check.hint && check.status !== 'ok' ? <div className="hint">{check.hint}</div> : null}
        {check.help && check.status === 'fail' ? (
          <div className="muted">
            Help: <DocTopic topic={check.help} />
          </div>
        ) : null}
      </div>
    </li>
  );
}

/** Check setup: the checks of `cova doctor` for the session's stage, optionally of this machine too. */
export function Setup() {
  const { project, stage } = useSession();
  const [machine, setMachine] = useState(false);
  const [report, setReport] = useState<DoctorReport>();
  const [error, setError] = useState<string>();
  const [running, setRunning] = useState(false);

  const check = async () => {
    if (!project) {
      return;
    }
    setRunning(true);
    setError(undefined);
    forgetSetupChecks(); // Getting started and Home read the new state
    try {
      setReport(await api.doctor(project, stage?.name, machine));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="screen">
      <h1>Check setup</h1>
      <p className="lead">
        Stages, addresses, secrets and – if you want – this machine: Node.js, browsers, Git, Copilot. The same
        checks as <code>cova doctor</code>.
      </p>
      <div className="toolbar">
        <label className="check">
          <input type="checkbox" checked={machine} onChange={(event) => setMachine(event.target.checked)} />
          Also check this machine
        </label>
        <button type="button" className="primary" onClick={() => void check()} disabled={running}>
          {running ? 'Checking…' : `Check ${project ?? ''} · ${stage?.name ?? ''}`}
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {report ? (
        <>
          <p className={report.problems ? 'error' : 'passed'}>
            {report.problems ? `${report.problems} problem${report.problems > 1 ? 's' : ''}` : 'No problems'}
            {report.warnings ? `, ${report.warnings} warning${report.warnings > 1 ? 's' : ''}` : ''}
          </p>
          <div className="panel">
            {report.items.map((item, index) =>
              item.kind === 'section' ? (
                <section key={index} aria-label={item.title}>
                  <h3>{item.title}</h3>
                  <ul className="checks">
                    {item.checks.map((entry, position) => (
                      <Check key={position} check={entry} />
                    ))}
                  </ul>
                </section>
              ) : item.kind === 'stage' ? (
                <section key={index} aria-label={`Stage ${item.name}`}>
                  <h3>
                    Stage {item.name}
                    {item.description ? <span className="muted"> – {item.description}</span> : null}
                  </h3>
                  <dl className="facts">
                    {item.facts.map(([label, value]) => (
                      <div key={label} className="fact">
                        <dt>{label}</dt>
                        <dd className="mono">{value}</dd>
                      </div>
                    ))}
                  </dl>
                </section>
              ) : (
                <ul key={index} className="checks">
                  <Check check={item.check} />
                </ul>
              ),
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
