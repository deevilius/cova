import { useState } from 'react';

import { useAction } from '../action';
import { practiceApi } from '../api';
import { useSession } from '../session';

/** Opens the practice mode in a window of its own; nothing in the practice mode itself. */
export function StartPractice({ className = 'ghost' }: { className?: string }) {
  const { info } = useSession();
  const { busy, error, run } = useAction();
  const [opened, setOpened] = useState<{ loginUrl?: string }>();
  if (info.practice) {
    return null;
  }
  return (
    <span className="practice-start">
      <button
        type="button"
        className={className}
        disabled={busy}
        onClick={() => void run(async () => setOpened(await practiceApi.start()))}
      >
        {busy ? 'Starting practice mode…' : 'Start practice mode'}
      </button>
      <span role="status">
        {error ? <span className="error">{error}</span> : null}
        {!busy && !error && opened ? (
          opened.loginUrl ? (
            <a href={opened.loginUrl} target="_blank" rel="noreferrer">
              Open the practice mode
            </a>
          ) : (
            <span className="muted">It is open in its own window.</span>
          )
        ) : null}
      </span>
    </span>
  );
}

/** Ends the practice mode: its server stops and its window closes. */
export function EndPractice() {
  const { busy, error, run } = useAction();
  return (
    <button
      type="button"
      className="ghost practice-end"
      disabled={busy}
      title={error ?? 'Closes the practice mode. The next start begins again with fresh data.'}
      onClick={() => void run(() => practiceApi.end())}
    >
      End practice
    </button>
  );
}
