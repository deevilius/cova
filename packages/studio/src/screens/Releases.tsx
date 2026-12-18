import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  api,
  type FixVersion,
  type GateResult,
  type GateStatus,
  type LibraryInfo,
  plural,
  type Release,
  type ScopeSuggestion,
} from '../api';
import { TraceTable } from '../components/TraceTable';
import { useSession } from '../session';

const ICON: Record<GateStatus, string> = { pass: '✔', warn: '!', fail: '✘', skip: '–' };
const CHECK_CLASS: Record<GateStatus, string> = { pass: 'ok', warn: 'warn', fail: 'fail', skip: 'skip' };
const VERDICT = {
  go: 'GO – every check passed',
  'no-go': 'NO-GO – at least one check failed',
  incomplete: 'INCOMPLETE – no check failed, but not everything could be checked',
} as const;

type Gate = GateResult & { release: Release; markdown: string };

function GateView({ version }: { version: string }) {
  const [gate, setGate] = useState<Gate>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);

  const evaluate = useCallback(async () => {
    setLoading(true);
    setError(undefined);
    try {
      setGate(await api.gate(version));
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setLoading(false);
    }
  }, [version]);

  useEffect(() => {
    setGate(undefined);
    void evaluate();
  }, [evaluate]);

  const download = () => {
    if (!gate) {
      return;
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([gate.markdown], { type: 'text/markdown' }));
    link.download = `release-${version}.md`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <section aria-label={`Gate of ${version}`}>
      <div className="toolbar">
        <button type="button" className="ghost" onClick={() => void evaluate()} disabled={loading}>
          {loading ? 'Evaluating…' : 'Evaluate again'}
        </button>
        <button
          type="button"
          className="ghost"
          disabled={!gate}
          onClick={() =>
            gate &&
            void navigator.clipboard?.writeText(gate.markdown).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 2000);
            })
          }
        >
          {copied ? 'Copied' : 'Copy as Markdown'}
        </button>
        <button type="button" className="ghost" disabled={!gate} onClick={download}>
          Download Markdown
        </button>
      </div>
      {error ? <p className="error">{error}</p> : null}
      {loading && !gate ? <p className="muted">Asking the library, Jira, Octane and Jenkins…</p> : null}
      {gate ? (
        <>
          <div className={`verdict ${gate.verdict}`} role="status">
            {VERDICT[gate.verdict]}
          </div>
          <ul className="checks panel">
            {gate.checks.map((check) => (
              <li key={check.id} className={`check-item ${CHECK_CLASS[check.status]}`}>
                <span className="check-icon" aria-label={check.status}>
                  {ICON[check.status]}
                </span>
                <div>
                  <strong>{check.title}</strong> – {check.detail}
                  {check.items.length && check.status !== 'pass' ? (
                    <ul className="case-lines muted">
                      {check.items.slice(0, 12).map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                      {check.items.length > 12 ? <li>… {check.items.length - 12} more</li> : null}
                    </ul>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
          {gate.tickets.length ? (
            <>
              <h3>Tickets</h3>
              <table className="table" aria-label="Tickets">
                <tbody>
                  {gate.tickets.map((ticket) => (
                    <tr key={ticket.key}>
                      <td>
                        <a className="link" href={ticket.url} target="_blank" rel="noreferrer">
                          {ticket.key}
                        </a>
                      </td>
                      <td>{ticket.summary}</td>
                      <td className={ticket.done ? 'passed' : 'muted'}>{ticket.status}</td>
                      <td className="muted">{ticket.capabilities.join(', ') || 'no capability'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          ) : null}
          <h3>Traceability</h3>
          <TraceTable rows={gate.rows} />
        </>
      ) : null}
    </section>
  );
}

/** Picks the scope of a release: from the tickets of a Jira fix version, or by hand. */
function ScopeEditor({
  initial,
  onCancel,
  onSaved,
}: {
  initial?: Release;
  onCancel: () => void;
  onSaved: (version: string) => void;
}) {
  const { info, stages } = useSession();
  const [jira, setJira] = useState(initial?.jira ?? '');
  const [versions, setVersions] = useState<FixVersion[]>();
  const [version, setVersion] = useState(initial?.version ?? '');
  const [stage, setStage] = useState(initial?.stage ?? '');
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [suggestion, setSuggestion] = useState<ScopeSuggestion>();
  const [tickets, setTickets] = useState<string[]>(initial?.tickets ?? []);
  const [cases, setCases] = useState<Set<string>>(new Set(initial?.cases ?? []));
  const [libraries, setLibraries] = useState<LibraryInfo[]>([]);
  const [error, setError] = useState<{ text: string; at: 'jira' | 'save' }>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void Promise.all(info.projects.map((project) => api.library(project.name).catch(() => undefined))).then(
      (all) => setLibraries(all.filter((library): library is LibraryInfo => Boolean(library?.exists))),
    );
  }, [info.projects]);

  const act = async (work: () => Promise<void>, at: 'jira' | 'save' = 'jira') => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError({ text: (failure as Error).message, at });
    } finally {
      setBusy(false);
    }
  };

  const loadVersions = () =>
    act(async () => {
      const result = await api.fixVersions(jira || undefined);
      setJira(result.project);
      setVersions(result.versions);
    });

  const suggest = () =>
    act(async () => {
      const result = await api.suggestScope(jira, version);
      setSuggestion(result);
      setTickets(result.tickets.map((ticket) => ticket.key));
      setCases(new Set([...cases, ...result.suggested]));
    });

  const toggle = (id: string) => {
    const next = new Set(cases);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setCases(next);
  };

  const save = () =>
    act(async () => {
      await api.saveRelease({
        version: version.trim(),
        ...(jira ? { jira } : {}),
        ...(stage ? { stage } : {}),
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        ...(initial?.created ? { created: initial.created } : {}),
        tickets,
        cases: [...cases],
      });
      onSaved(version.trim());
    }, 'save');

  const touched = useMemo(
    () =>
      new Set(suggestion?.capabilities.map((capability) => `${capability.project}/${capability.capability}`)),
    [suggestion],
  );

  return (
    <div className="panel form scope-editor" aria-label="Release scope">
      <h2>{initial ? `Scope of ${initial.version}` : 'New release'}</h2>
      <div className="form-row">
        <label className="field">
          <span>Jira project</span>
          <input
            value={jira}
            placeholder="SHOP (empty: your default)"
            onChange={(event) => setJira(event.target.value.toUpperCase())}
          />
        </label>
        <div className="field">
          <span>&nbsp;</span>
          <button type="button" className="ghost" onClick={() => void loadVersions()} disabled={busy}>
            Load fix versions
          </button>
        </div>
      </div>
      <div className="form-row">
        <label className="field">
          <span>Fix version</span>
          {versions ? (
            <select
              value={version}
              onChange={(event) => setVersion(event.target.value)}
              aria-label="Fix version"
            >
              <option value="">– pick –</option>
              {versions.map((candidate) => (
                <option key={candidate.id} value={candidate.name}>
                  {candidate.name}
                  {candidate.releaseDate ? ` (${candidate.releaseDate})` : ''}
                  {candidate.released ? ' – released' : ''}
                </option>
              ))}
            </select>
          ) : (
            <input
              value={version}
              placeholder="2026.12"
              aria-label="Fix version"
              onChange={(event) => setVersion(event.target.value)}
            />
          )}
        </label>
        <label className="field">
          <span>Acceptance stage</span>
          <select value={stage} onChange={(event) => setStage(event.target.value)}>
            <option value="">–</option>
            {stages.map((candidate) => (
              <option key={candidate.name} value={candidate.name}>
                {candidate.name}
              </option>
            ))}
          </select>
        </label>
        <div className="field">
          <span>&nbsp;</span>
          <button
            type="button"
            className="ghost"
            onClick={() => void suggest()}
            disabled={busy || !jira || !version}
          >
            Suggest scope from Jira
          </button>
        </div>
      </div>
      {error?.at === 'jira' ? <p className="error">{error.text}</p> : null}
      {suggestion ? (
        <section>
          <h3>
            {plural(suggestion.tickets.length, 'ticket')} in {suggestion.version}
          </h3>
          {suggestion.unmapped.length ? (
            <p className="notice">
              No capability for {suggestion.unmapped.join(', ')} – give the tickets a component or label from
              capabilities.yml, or pick the cases by hand.
            </p>
          ) : null}
          <table className="table" aria-label="Tickets of the fix version">
            <tbody>
              {suggestion.tickets.map((ticket) => (
                <tr key={ticket.key}>
                  <td>
                    <a className="link" href={ticket.url} target="_blank" rel="noreferrer">
                      {ticket.key}
                    </a>
                  </td>
                  <td>{ticket.summary}</td>
                  <td className="muted">{ticket.status}</td>
                  <td>{ticket.capabilities.join(', ') || <span className="failed">no capability</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : tickets.length ? (
        <p className="muted">Tickets: {tickets.join(', ')}</p>
      ) : null}
      <section aria-label="Test cases in scope">
        <h3>
          Test cases <span className="muted">– {plural(cases.size, 'case')} in scope</span>
        </h3>
        {libraries.map((library) =>
          library.capabilities.map((capability) => {
            const list = library.cases.filter(
              (testCase) => testCase.capability === capability.name && testCase.status !== 'obsolete',
            );
            if (list.length === 0) {
              return null;
            }
            const key = `${library.project}/${capability.name}`;
            return (
              <fieldset key={key} className={touched.has(key) ? 'touched' : undefined}>
                <legend>
                  {library.project} · {capability.title}
                  {touched.has(key) ? <span className="badge warn">touched by the tickets</span> : null}
                </legend>
                {list.map((testCase) => (
                  <label key={testCase.id} className="check">
                    <input
                      type="checkbox"
                      checked={cases.has(testCase.id)}
                      onChange={() => toggle(testCase.id)}
                    />
                    <span>
                      <span className="mono">{testCase.id}</span> {testCase.title}
                      <span className="muted">
                        {' '}
                        · {testCase.status}
                        {testCase.regression ? ' · regression' : ''}
                        {testCase.octane ? '' : ' · not in Octane'}
                      </span>
                    </span>
                  </label>
                ))}
              </fieldset>
            );
          }),
        )}
      </section>
      <label className="field">
        <span>Notes</span>
        <input value={notes} onChange={(event) => setNotes(event.target.value)} />
      </label>
      {error?.at === 'save' ? <p className="error">{error.text}</p> : null}
      <div className="actions start">
        <button
          type="button"
          className="primary"
          onClick={() => void save()}
          disabled={busy || !version.trim()}
        >
          Save scope
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <span className="muted">Saved as qa/releases/&lt;version&gt;.yml – review it in a pull request.</span>
      </div>
    </div>
  );
}

/** Releases: the scope of a Jira fix version and its go/no-go for the acceptance. */
export function Releases() {
  const [releases, setReleases] = useState<Release[]>();
  const [problems, setProblems] = useState<string[]>([]);
  const [selected, setSelected] = useState<string>();
  const [editing, setEditing] = useState<Release | 'new'>();
  const [error, setError] = useState<string>();

  const load = useCallback(async (select?: string) => {
    try {
      const result = await api.releases();
      setReleases(result.releases);
      setProblems(result.problems.map((problem) => `${problem.file}: ${problem.message}`));
      setSelected((current) => select ?? current ?? result.releases[0]?.version);
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => void load(), [load]);
  const current = releases?.find((release) => release.version === selected);

  return (
    <div className="screen">
      <div className="title-row">
        <h1>Releases</h1>
        <button type="button" className="primary" onClick={() => setEditing('new')}>
          New release
        </button>
      </div>
      <p className="lead">
        A release is a Jira fix version: its tickets lead to the capabilities they touch, their library cases
        are the scope, and the gate says whether it is ready for the acceptance.
      </p>
      {error ? <p className="error">{error}</p> : null}
      {problems.map((problem) => (
        <p key={problem} className="error">
          {problem}
        </p>
      ))}
      {editing ? (
        <ScopeEditor
          key={editing === 'new' ? 'new' : editing.version}
          {...(editing === 'new' ? {} : { initial: editing })}
          onCancel={() => setEditing(undefined)}
          onSaved={(version) => {
            setEditing(undefined);
            void load(version);
          }}
        />
      ) : releases && releases.length === 0 ? (
        <p className="muted">No release yet – start with “New release”.</p>
      ) : (
        <div className="split">
          <div className="run-list" aria-label="Releases">
            {releases?.map((release) => (
              <button
                type="button"
                key={release.version}
                className={`run-item${release.version === selected ? ' active' : ''}`}
                aria-current={release.version === selected}
                onClick={() => setSelected(release.version)}
              >
                <span className="run-title">{release.version}</span>
                <span className="muted">
                  {plural(release.cases.length, 'case')} · {plural(release.tickets.length, 'ticket')}
                  {release.stage ? ` · ${release.stage}` : ''}
                </span>
              </button>
            ))}
          </div>
          <div>
            {current ? (
              <>
                <div className="title-row">
                  <h2>
                    Release {current.version}
                    {current.jira ? <span className="muted"> · {current.jira}</span> : null}
                  </h2>
                  <button type="button" className="ghost" onClick={() => setEditing(current)}>
                    Change scope
                  </button>
                </div>
                {current.notes ? <p className="muted">{current.notes}</p> : null}
                <GateView key={current.version} version={current.version} />
              </>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
