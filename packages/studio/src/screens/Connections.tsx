import { type FormEvent, useEffect, useRef, useState } from 'react';

import { useAction } from '../action';
import { useSearch } from '../routes';
import { useSession } from '../session';
import { api, type ConnectionsInfo, type ServiceState } from '../api';

const SOURCE: Record<string, string> = {
  environment: 'from the environment',
  '.env': 'from .env',
  settings: 'your settings',
  'credential store': 'in the credential store',
};

function ServiceCard({
  state,
  wanted,
  onSaved,
}: {
  state: ServiceState;
  /** The tester came here to connect this service. */
  wanted: boolean;
  onSaved: (info: ConnectionsInfo) => void;
}) {
  const card = useRef<HTMLElement>(null);
  useEffect(() => {
    if (wanted) {
      card.current?.scrollIntoView?.({ block: 'center' });
      card.current?.querySelector<HTMLInputElement>('input:not(:disabled)')?.focus();
    }
  }, [wanted]);
  const editable = (field: ServiceState['fields'][number]) =>
    field.source !== 'environment' && field.source !== '.env';
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(state.fields.filter(editable).map((field) => [field.variable, field.value ?? ''])),
  );
  const [secret, setSecret] = useState('');
  const [message, setMessage] = useState<string>();
  const { busy, error, run } = useAction();
  const { reloadStages } = useSession();

  const act = (work: () => Promise<void>) => {
    setMessage(undefined);
    return run(work);
  };

  const save = (event: FormEvent) => {
    event.preventDefault();
    void act(async () => {
      onSaved(await api.saveConnection(state.service, values, secret || undefined));
      setSecret('');
      if (state.service === 'environments') {
        reloadStages();
      }
      setMessage('Saved.');
    });
  };

  const token = state.secret;
  const secretFixed = token?.source === 'environment' || token?.source === '.env';

  return (
    <section ref={card} className={`panel connection${wanted ? ' wanted' : ''}`} aria-label={state.title}>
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
        {token ? (
          <label className="field">
            <span>
              {token.label}
              {token.set ? <span className="muted"> – set, {SOURCE[token.source ?? ''] ?? ''}</span> : null}
            </span>
            <input
              type="password"
              autoComplete="off"
              value={secret}
              disabled={secretFixed}
              placeholder={token.set ? '•••••••• (leave empty to keep)' : token.help}
              aria-label={`${state.title} ${token.label}`}
              onChange={(event) => setSecret(event.target.value)}
            />
            <span className="hint">{token.help}</span>
          </label>
        ) : null}
        <div className="actions start">
          <button type="submit" className="primary" disabled={busy}>
            Save
          </button>
          {token ? (
            <button
              type="button"
              className="ghost"
              disabled={busy || !state.configured}
              onClick={() =>
                void act(async () => setMessage((await api.testConnection(state.service)).message))
              }
            >
              Test connection
            </button>
          ) : null}
          {token?.source === 'credential store' ? (
            <button
              type="button"
              className="ghost"
              disabled={busy}
              onClick={() =>
                void act(async () => {
                  onSaved(await api.forgetConnection(state.service));
                  setMessage('Token removed.');
                })
              }
            >
              Remove token
            </button>
          ) : null}
        </div>
        {(error ?? message) ? (
          <p className={error ? 'error' : 'passed'} role="status">
            {error ?? message}
          </p>
        ) : null}
      </form>
    </section>
  );
}

/** Connections: the addresses of the test environments and your access to Jira, Octane, Jenkins and Confluence. */
export function Connections() {
  const [info, setInfo] = useState<ConnectionsInfo>();
  const [error, setError] = useState<string>();
  const wanted = useSearch().get('service');

  useEffect(() => {
    api.connections().then(setInfo, (failure: Error) => setError(failure.message));
  }, []);

  return (
    <div className="screen">
      <h1>Connections</h1>
      <p className="lead">
        The addresses of the test environments and your access to Jira, Octane, Jenkins and Confluence.
        Addresses are kept in <code>{info?.settingsFile ?? '~/.cova/settings.json'}</code> (or come from the
        environment and <code>.env</code>), tokens in the{' '}
        {info?.store.kind === 'file' ? 'credential file' : 'Windows Credential Manager'} – never in the
        repository, and the page never sees them again.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {info?.store.warning ? <p className="notice">{info.store.warning}</p> : null}
      {info ? (
        <div className="connections">
          {info.services.map((state) => (
            <ServiceCard
              key={state.service}
              state={state}
              wanted={state.service === wanted}
              onSaved={setInfo}
            />
          ))}
        </div>
      ) : !error ? (
        <p className="muted">Loading…</p>
      ) : null}
    </div>
  );
}
