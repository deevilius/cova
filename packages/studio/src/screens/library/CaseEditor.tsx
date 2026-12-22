import { type FormEvent, useState } from 'react';

import { useAction } from '../../action';
import {
  api,
  type CaseBody,
  type CaseKind,
  type CasePriority,
  type CaseStatus,
  type LibraryInfo,
} from '../../api';
import { KINDS, PRIORITIES, STATUSES } from '../../cases';

const toLines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
const toList = (text: string) =>
  text
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);

/** The form of a new or existing case. */
export function CaseEditor({
  library,
  initial,
  onCancel,
  onSaved,
}: {
  library: LibraryInfo;
  initial: CaseBody;
  onCancel: () => void;
  onSaved: (id: string) => void;
}) {
  const [body, setBody] = useState(initial);
  const [text, setText] = useState({
    preconditions: initial.preconditions.join('\n'),
    steps: initial.steps.join('\n'),
    expectedResults: initial.expectedResults.join('\n'),
    specs: initial.specs.join('\n'),
    tags: initial.tags.join(', '),
    jira: initial.jira.join(', '),
  });
  const { busy, error, run } = useAction();
  const set = <K extends keyof CaseBody>(key: K, value: CaseBody[K]) => setBody({ ...body, [key]: value });
  const area = (key: keyof typeof text, label: string, hint: string, rows = 4) => (
    <label className="field">
      <span>
        {label} <span className="muted">– {hint}</span>
      </span>
      <textarea
        rows={rows}
        value={text[key]}
        onChange={(event) => setText({ ...text, [key]: event.target.value })}
      />
    </label>
  );

  const save = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      const saved = await api.saveCase(library.project, {
        ...body,
        preconditions: toLines(text.preconditions),
        steps: toLines(text.steps),
        expectedResults: toLines(text.expectedResults),
        specs: toLines(text.specs),
        tags: toList(text.tags),
        jira: toList(text.jira),
      });
      onSaved(saved.id);
    });
  };

  return (
    <form className="panel form case-editor" onSubmit={save} aria-label="Edit test case">
      <h2>{initial.id ? `Edit ${initial.id}` : `New case ${library.nextId}`}</h2>
      <label className="field">
        <span>Title – what has to work, in business language</span>
        <input required value={body.title} onChange={(event) => set('title', event.target.value)} />
      </label>
      <div className="form-row">
        <label className="field">
          <span>Capability</span>
          <select value={body.capability} onChange={(event) => set('capability', event.target.value)}>
            {library.capabilities.map((capability) => (
              <option key={capability.name} value={capability.name}>
                {capability.title}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Kind</span>
          <select value={body.kind} onChange={(event) => set('kind', event.target.value as CaseKind)}>
            {KINDS.map((kind) => (
              <option key={kind}>{kind}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Priority</span>
          <select
            value={body.priority}
            onChange={(event) => set('priority', event.target.value as CasePriority)}
          >
            {PRIORITIES.map((priority) => (
              <option key={priority}>{priority}</option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Status</span>
          <select value={body.status} onChange={(event) => set('status', event.target.value as CaseStatus)}>
            {STATUSES.filter((status) => status !== 'published' || initial.status === 'published').map(
              (status) => (
                <option key={status}>{status}</option>
              ),
            )}
          </select>
        </label>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={body.regression}
          onChange={(event) => set('regression', event.target.checked)}
        />
        Part of the regression set
      </label>
      {area('preconditions', 'Preconditions', 'one per line', 3)}
      {area('steps', 'Steps', 'one per line, in order', 5)}
      {area('expectedResults', 'Expected results', 'one per line', 3)}
      {area('specs', 'Automated by', 'spec/web/cart.spec.ts#test title, one per line', 2)}
      <div className="form-row">
        <label className="field">
          <span>Jira tickets</span>
          <input
            value={text.jira}
            placeholder="SHOP-101"
            onChange={(event) => setText({ ...text, jira: event.target.value })}
          />
        </label>
        <label className="field">
          <span>Tags</span>
          <input value={text.tags} onChange={(event) => setText({ ...text, tags: event.target.value })} />
        </label>
      </div>
      {error ? <p className="error">{error}</p> : null}
      <div className="actions start">
        <button type="submit" className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className="ghost" onClick={onCancel}>
          Cancel
        </button>
        <span className="muted">Saved as a file in qa/library/ – review it in a pull request.</span>
      </div>
    </form>
  );
}
