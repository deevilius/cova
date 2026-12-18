import { useCallback, useEffect, useState } from 'react';

import { api, type OverviewInfo } from './api';

/** The tests, browsers and tags of a project – listing them takes Playwright a few seconds, so the server caches. */
export function useOverview(project: string | undefined): {
  overview: OverviewInfo | undefined;
  error: string | undefined;
  loading: boolean;
  refresh: () => void;
} {
  const [overview, setOverview] = useState<OverviewInfo>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    if (!project) {
      return;
    }
    let current = true;
    setLoading(true);
    setError(undefined);
    api.overview(project, generation > 0).then(
      (loaded) => {
        if (current) {
          setOverview(loaded);
          setLoading(false);
        }
      },
      (failure: unknown) => {
        if (current) {
          setError((failure as Error).message);
          setLoading(false);
        }
      },
    );
    return () => {
      current = false;
    };
  }, [project, generation]);

  const refresh = useCallback(() => setGeneration((value) => value + 1), []);
  return { overview: overview?.project === project ? overview : undefined, error, loading, refresh };
}
