import { useState } from 'react';

export interface Action {
  /** Whether the work is still going – disable the button. */
  busy: boolean;
  /** Why the last work failed; cleared when the next one starts. */
  error: string | undefined;
  run: (work: () => Promise<unknown>) => Promise<void>;
  clear: () => void;
}

/** Work that a click starts, with what the screen shows of it: busy while it runs, the message when it fails. */
export function useAction(): Action {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, clear: () => setError(undefined) };
}
