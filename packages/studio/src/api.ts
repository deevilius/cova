/** The JSON shapes of the local API (`packages/cli/src/server/api.ts`). */

export interface SessionInfo {
  version: string;
  workspace: string;
  projects: Array<{ name: string; description?: string }>;
  last: { project?: string; stage?: string };
}

export interface StageInfo {
  project: string;
  name: string;
  description?: string;
  default: boolean;
  baseUrl: string;
  apiUrl: string;
  roles: string[];
  onlyTags: string[];
  excludeTags: string[];
  production: boolean;
  ai: 'auto' | 'ask' | 'blocked';
  placeholder: boolean;
}

export interface FailedTest {
  title: string;
  location: string;
  project: string;
  error: string;
  details?: string;
  trace?: string;
}

export interface Counts {
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
}

export interface RunInfo {
  project: string;
  stage: string;
  finished: number;
  summary: Counts & {
    duration: number;
    projects: Record<string, Counts>;
    failures: FailedTest[];
    flakes: FailedTest[];
  };
  reports: { serenity: boolean; playwright: boolean };
}

/** An error answer of the API; `status` 401 means the browser is not signed in. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function get<T>(path: string): Promise<T> {
  const response = await fetch(path, { credentials: 'same-origin', headers: { Accept: 'application/json' } });
  if (!response.ok) {
    let message = response.statusText;
    try {
      message = ((await response.json()) as { error?: string }).error ?? message;
    } catch {
      // not JSON
    }
    throw new ApiError(response.status, message);
  }
  return (await response.json()) as T;
}

export const api = {
  session: () => get<SessionInfo>('/api/session'),
  stages: (project: string) => get<StageInfo[]>(`/api/projects/${encodeURIComponent(project)}/stages`),
  results: () => get<RunInfo[]>('/api/results'),
};

/** Total number of tests of a run. */
export function total(counts: Counts): number {
  return counts.passed + counts.failed + counts.flaky + counts.skipped;
}

/** "5 min ago", "3 h ago", "2 d ago". */
export function ago(time: number, now = Date.now()): string {
  const minutes = Math.round((now - time) / 60_000);
  if (minutes < 1) {
    return 'just now';
  }
  if (minutes < 60) {
    return `${minutes} min ago`;
  }
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`;
}

/** "6.2 s", "3 min 4 s". */
export function duration(ms: number): string {
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  const seconds = Math.round(ms / 1000);
  return `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
}
