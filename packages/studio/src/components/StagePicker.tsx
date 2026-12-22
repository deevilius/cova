import { type FormEvent, useState } from 'react';

import { useAction } from '../action';
import { useSession } from '../session';

/** Value of the entry that opens the text field; no stage is called like that. */
const OTHER = '…';

/** The stage in the header: a short list and – in projects with numbered stages – any other one by its name. */
export function StagePicker() {
  const { stage, stages, others, selectStage, openStage } = useSession();
  const [typing, setTyping] = useState(false);
  const [name, setName] = useState('');
  const { busy, error, clear, run } = useAction();

  const close = () => {
    setTyping(false);
    setName('');
    clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const wanted = name.trim().toLowerCase();
    if (wanted) {
      void run(async () => {
        await openStage(wanted);
        close();
      });
    }
  };

  if (typing) {
    return (
      <form className="picker" onSubmit={submit}>
        <label htmlFor="stage-name">Stage</label>
        <input
          id="stage-name"
          autoFocus
          autoComplete="off"
          placeholder={others}
          value={name}
          aria-invalid={error ? true : undefined}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => event.key === 'Escape' && close()}
        />
        <button type="submit" className="mini" disabled={busy || !name.trim()}>
          Use
        </button>
        <button type="button" className="mini" onClick={close}>
          Cancel
        </button>
        {error ? (
          <span className="error" role="alert">
            {error}
          </span>
        ) : null}
      </form>
    );
  }

  return (
    <label className="picker">
      <span>Stage</span>
      <select
        aria-label="Stage"
        value={stage?.name ?? ''}
        disabled={stages.length === 0}
        onChange={(event) =>
          event.target.value === OTHER ? setTyping(true) : selectStage(event.target.value)
        }
      >
        {stages.map((s) => (
          <option key={s.name} value={s.name} title={s.description}>
            {s.name}
            {s.production ? ' (production)' : ''}
          </option>
        ))}
        {others ? <option value={OTHER}>Other…</option> : null}
      </select>
    </label>
  );
}
