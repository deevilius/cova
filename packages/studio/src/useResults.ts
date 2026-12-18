import { useEffect, useState } from 'react';

import { api, type RunInfo } from './api';

/** The last runs of all projects; `undefined` while loading. Loads again when `reload` changes (a run ended). */
export function useResults(reload?: unknown): { runs: RunInfo[] | undefined; error: string | undefined } {
  const [runs, setRuns] = useState<RunInfo[]>();
  const [error, setError] = useState<string>();
  useEffect(() => {
    let current = true;
    api.results().then(
      (loaded) => current && setRuns(loaded),
      (failure: unknown) => current && setError((failure as Error).message),
    );
    return () => {
      current = false;
    };
  }, [reload]);
  return { runs, error };
}
