import { type FormEvent, useState } from 'react';

import { api } from '../api';
import { useSession } from '../session';

type Kind = 'spec' | 'stage' | 'project';

const specKinds = [
  ['web', 'Web – a page in the browser'],
  ['api', 'API – requests and responses'],
  ['hybrid', 'Hybrid – set up by API, check in the browser'],
  ['db', 'Database – Oracle queries'],
  ['a11y', 'Accessibility – axe checks of a page'],
] as const;

/** Create: a spec from a template, a stage of the project, or a whole new project – never overwrites a file. */
export function Create() {
  const { project } = useSession();
  const [kind, setKind] = useState<Kind>('spec');
  const [fields, setFields] = useState<Record<string, string | boolean>>({ specKind: 'web' });
  const [result, setResult] = useState<{ created: string[]; hint?: string }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);

  const field = (name: string) => (typeof fields[name] === 'string' ? (fields[name] as string) : '');
  const set = (name: string, value: string | boolean) => setFields({ ...fields, [name]: value });

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    try {
      setResult(await api.create({ ...fields, kind, project }));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="screen">
      <h1>Create</h1>
      <p className="lead">
        From the COVA templates – the same as <code>cova new</code>. Existing files are never overwritten.
      </p>

      <div className="tabs" role="tablist" aria-label="What to create">
        {(['spec', 'stage', 'project'] as const).map((name) => (
          <button
            key={name}
            type="button"
            role="tab"
            aria-selected={kind === name}
            className={kind === name ? 'active' : undefined}
            onClick={() => {
              setKind(name);
              setResult(undefined);
              setError(undefined);
            }}
          >
            {name === 'spec' ? 'Spec' : name === 'stage' ? 'Stage' : 'Project'}
          </button>
        ))}
      </div>

      <form className="panel form" onSubmit={(event) => void submit(event)}>
        {kind === 'spec' ? (
          <>
            <p className="muted">
              A test file in project <strong>{project}</strong>:{' '}
              <code>spec/&lt;kind&gt;/&lt;name&gt;.spec.ts</code>.
            </p>
            <label className="field">
              <span>Kind</span>
              <select value={field('specKind')} onChange={(event) => set('specKind', event.target.value)}>
                {specKinds.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Name</span>
              <input
                required
                pattern="[A-Za-z0-9][A-Za-z0-9_\-]*"
                placeholder="checkout"
                value={field('name')}
                onChange={(event) => set('name', event.target.value)}
              />
            </label>
          </>
        ) : null}

        {kind === 'stage' ? (
          <>
            <p className="muted">
              An environment of project <strong>{project}</strong>: <code>environments/&lt;name&gt;.ts</code>,
              registered in its index. Secrets go into a git-ignored <code>.env.&lt;name&gt;</code> – never
              here.
            </p>
            <label className="field">
              <span>Name</span>
              <input
                required
                pattern="[a-z0-9][a-z0-9\-]*"
                placeholder="test"
                value={field('name')}
                onChange={(event) => set('name', event.target.value)}
              />
            </label>
            <label className="field">
              <span>Base URL</span>
              <input
                required
                type="url"
                placeholder="https://app.test.example.com/"
                value={field('baseUrl')}
                onChange={(event) => set('baseUrl', event.target.value)}
              />
            </label>
            <label className="field">
              <span>API URL (optional)</span>
              <input
                type="url"
                value={field('apiUrl')}
                onChange={(event) => set('apiUrl', event.target.value)}
              />
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={fields.withDatabase === true}
                onChange={(event) => set('withDatabase', event.target.checked)}
              />
              The stage uses an Oracle database
            </label>
          </>
        ) : null}

        {kind === 'project' ? (
          <>
            <p className="muted">
              Tests for another application: <code>projects/&lt;name&gt;</code> with a stage, a sample spec
              and its configuration.
            </p>
            <label className="field">
              <span>Name</span>
              <input
                required
                pattern="[a-z0-9][a-z0-9\-]*"
                placeholder="onlinebanking"
                value={field('name')}
                onChange={(event) => set('name', event.target.value)}
              />
            </label>
            <label className="field">
              <span>Base URL</span>
              <input
                type="url"
                placeholder="https://example.com/"
                value={field('baseUrl')}
                onChange={(event) => set('baseUrl', event.target.value)}
              />
            </label>
          </>
        ) : null}

        <div className="actions">
          <button type="submit" className="primary" disabled={busy}>
            {busy ? 'Creating…' : 'Create'}
          </button>
        </div>
        {error ? <p className="error">{error}</p> : null}
        {result ? (
          <div className="notice" role="status">
            <strong>Created</strong>
            <ul className="plain mono">
              {result.created.map((file) => (
                <li key={file}>{file}</li>
              ))}
            </ul>
            {result.hint ? <p>{result.hint}</p> : null}
          </div>
        ) : null}
      </form>
    </div>
  );
}
