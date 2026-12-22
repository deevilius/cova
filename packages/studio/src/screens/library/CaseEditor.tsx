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
import { STATUSES } from '../../cases';
import { CapabilityOptions } from '../../components/CapabilityOptions';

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
  const { fields, sections, kinds, priorities } = library.definition;
  const [own, setOwn] = useState<Record<string, string>>(() =>
    Object.fromEntries([
      ...fields.map(({ key }) => [key, [initial.fields?.[key] ?? []].flat().join(', ')] as const),
      ...sections.map(({ key }) => [key, (initial.sections?.[key] ?? []).join('\n')] as const),
    ]),
  );
  const headingOf = (key: string, fallback: string) =>
    sections.find((section) => section.key === key)?.heading ?? fallback;
  // a value the project no longer allows stays visible until somebody changes it
  const withCurrent = <T extends string>(values: T[], current: T) =>
    values.includes(current) ? values : [current, ...values];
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

  type Need = LibraryInfo['definition']['fields'][number]['required'];
  const isNeeded = (required: Need) =>
    Array.isArray(required) ? required.includes(body.status) : required === true;
  /** ` (required)`, or the statuses that need it – the server refuses the case without it. */
  const need = (required: Need) => {
    return isNeeded(required) ? (
      <span className="required"> (required)</span>
    ) : Array.isArray(required) ? (
      <span className="muted"> (required when {required.join(' or ')})</span>
    ) : null;
  };
  const toggle = (key: string, value: string) => {
    const chosen = own[key]!.split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    const next = chosen.includes(value) ? chosen.filter((entry) => entry !== value) : [...chosen, value];
    setOwn({ ...own, [key]: next.join(', ') });
  };

  const ownSections = sections.filter((section) => section.own);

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
        ...(fields.length > 0
          ? {
              fields: Object.fromEntries(
                fields.map(({ key, list }) => [
                  key,
                  list
                    ? own[key]!.split(',')
                        .map((value) => value.trim())
                        .filter(Boolean)
                    : own[key]!.trim(),
                ]),
              ),
            }
          : {}),
        ...(ownSections.length > 0
          ? { sections: Object.fromEntries(ownSections.map(({ key }) => [key, toLines(own[key]!)])) }
          : {}),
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
            <CapabilityOptions library={library} />
          </select>
        </label>
        <label className="field">
          <span>Kind</span>
          <select value={body.kind} onChange={(event) => set('kind', event.target.value as CaseKind)}>
            {withCurrent(kinds, initial.kind).map((kind) => (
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
            {withCurrent(priorities, initial.priority).map((priority) => (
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
      {area('preconditions', headingOf('preconditions', 'Preconditions'), 'one per line', 3)}
      {area('steps', headingOf('steps', 'Steps'), 'one per line, in order', 5)}
      {area('expectedResults', headingOf('expectedResults', 'Expected results'), 'one per line', 3)}
      {ownSections.map(({ key, heading, description, required }) => (
        <label key={key} className="field">
          <span>
            {heading}
            {need(required)} <span className="muted">– {description ?? 'one per line'}</span>
          </span>
          <textarea
            rows={3}
            required={isNeeded(required)}
            value={own[key]}
            onChange={(event) => setOwn({ ...own, [key]: event.target.value })}
          />
        </label>
      ))}
      {area('specs', 'Automated by', 'spec/web/shop/cart/cart.spec.ts#test title, one per line', 2)}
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
      {fields.map(({ key, label, description, list, values, required }) =>
        values && list ? (
          <fieldset key={key} className="field choices">
            <legend>
              {label}
              {need(required)}
              {description ? <span className="muted"> – {description}</span> : null}
            </legend>
            {[...new Set([...values, ...own[key]!.split(',').map((entry) => entry.trim())])]
              .filter(Boolean)
              .map((value) => (
                <label key={value} className="check">
                  <input
                    type="checkbox"
                    checked={own[key]!.split(',').some((entry) => entry.trim() === value)}
                    onChange={() => toggle(key, value)}
                  />
                  {value}
                </label>
              ))}
          </fieldset>
        ) : (
          <label key={key} className="field">
            <span>
              {label}
              {need(required)}
              {description || list ? (
                <span className="muted"> – {description ?? 'separated by commas'}</span>
              ) : null}
            </span>
            {values ? (
              <select
                value={own[key]}
                required={isNeeded(required)}
                onChange={(event) => setOwn({ ...own, [key]: event.target.value })}
              >
                <option value="">–</option>
                {withCurrent(values, own[key] || values[0]!).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            ) : (
              <input
                value={own[key]}
                required={isNeeded(required)}
                onChange={(event) => setOwn({ ...own, [key]: event.target.value })}
              />
            )}
          </label>
        ),
      )}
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
