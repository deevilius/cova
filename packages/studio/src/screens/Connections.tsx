import { type FormEvent, useEffect, useState } from 'react';

import { api, type ConnectionsInfo, type ServiceState } from '../api';

const SOURCE: Record<string, string> = {
  environment: 'from the environment',
  '.env': 'from .env',
  settings: 'your settings',
  'credential store': 'in the credential store',
};

function ServiceCard({ state, onSaved }: { state: ServiceState; onSaved: (info: ConnectionsInfo) => void }) {
  const editable = (field: ServiceState['fields'][number]) =>
    field.source !== 'environment' && field.source !== '.env';
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(state.fields.filter(editable).map((field) => [field.variable, field.value ?? ''])),
  );
  const [secret, setSecret] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);

  const act = async (work: () => Promise<void>) => {
    setBusy(true);
    setMessage(undefined);
    try {
      await work();
    } catch (failure) {
      setMessage({ ok: false, text: (failure as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      onSaved(await api.saveConnection(state.service, values, secret || undefined));
      setSecret('');
      setMessage({ ok: true, text: 'Saved.' });
    });
  };

  const secretFixed = state.secret.source === 'environment' || state.secret.source === '.env';

  return (
    <section className="panel connection" aria-label={state.title}>
      <div className="title-row">
        <h2>{state.title}</h2>
        <span className={`badge ${state.configured ? 'ok' : 'subtle'}`}>
          {state.configured ? 'configured' : 'not configured'}
        </span>
      </div>
      <p className="muted">For {state.purpose}.</p>
      <form className="form" onSubmit={save}>
        {state.fields.map((field) => (
          <label key={field.variable} className="field">
            <span>
              {field.label}
              {field.optional ? <span className="muted"> (optional)</span> : null}
              {field.source && !editable(field) ? (
                <span className="muted"> – {SOURCE[field.source]}</span>
              ) : null}
            </span>
            <input
              value={editable(field) ? (values[field.variable] ?? '') : (field.value ?? '')}
              placeholder={field.placeholder}
              disabled={!editable(field)}
              aria-label={`${state.title} ${field.label}`}
              onChange={(event) => setValues({ ...values, [field.variable]: event.target.value })}
            />
          </label>
        ))}
        <label className="field">
          <span>
            {state.secret.label}
            {state.secret.set ? (
              <span className="muted"> – set, {SOURCE[state.secret.source ?? ''] ?? ''}</span>
            ) : null}
          </span>
          <input
            type="password"
            autoComplete="off"
            value={secret}
            disabled={secretFixed}
            placeholder={state.secret.set ? '•••••••• (leave empty to keep)' : state.secret.help}
            aria-label={`${state.title} ${state.secret.label}`}
            onChange={(event) => setSecret(event.target.value)}
          />
          <span className="hint">{state.secret.help}</span>
        </label>
        <div className="actions start">
          <button type="submit" className="primary" disabled={busy}>
            Save
          </button>
          <button
            type="button"
            className="ghost"
            disabled={busy || !state.configured}
            onClick={() =>
              void act(async () =>
                setMessage({ ok: true, text: (await api.testConnection(state.service)).message }),
              )
            }
          >
            Test connection
          </button>
          {state.secret.source === 'credential store' ? (
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  onSaved(await api.forgetConnection(state.service));
                  setMessage({ ok: true, text: 'Token removed.' });
                })
              }
            >
              Remove token
            </button>
          ) : null}
        </div>
        {message ? (
          <p className={message.ok ? 'passed' : 'error'} role="status">
            {message.text}
          </p>
        ) : null}
      </form>
    </section>
  );
}

/** Connections: addresses and personal tokens of Jira, Octane, Jenkins and Confluence – per user, never in Git. */
export function Connections() {
  const [info, setInfo] = useState<ConnectionsInfo>();
  const [error, setError] = useState<string>();

  useEffect(() => {
    api.connections().then(setInfo, (failure: Error) => setError(failure.message));
  }, []);

  return (
    <div className="screen">
      <h1>Connections</h1>
      <p className="lead">
        Your access to Jira, Octane, Jenkins and Confluence. Addresses are kept in{' '}
        <code>{info?.settingsFile ?? '~/.cova/settings.json'}</code> (or come from the environment and{' '}
        <code>.env</code>), tokens in the{' '}
        {info?.store.kind === 'file' ? 'credential file' : 'Windows Credential Manager'} – never in the
        repository, and the page never sees them again.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {info?.store.warning ? <p className="notice">{info.store.warning}</p> : null}
      {info ? (
        <div className="connections">
          {info.services.map((state) => (
            <ServiceCard key={state.service} state={state} onSaved={setInfo} />
          ))}
        </div>
      ) : !error ? (
        <p className="muted">Loading…</p>
      ) : null}
    </div>
  );
}
