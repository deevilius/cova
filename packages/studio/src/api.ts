/** The JSON shapes of the local API (`packages/cli/src/server/api.ts`). */

export interface SessionInfo {
  version: string;
  workspace: string;
  root: string;
  projects: Array<{ name: string; description?: string }>;
  last: { project?: string; stage?: string; browsers?: string; tags?: string[] };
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
  /** The last runs of this project and stage, oldest first. */
  history: Array<Counts & { finished: number; duration: number }>;
}

export interface TestCase {
  file: string;
  line: number;
  title: string;
  tags: string[];
  projects: string[];
}

export interface OverviewInfo {
  project: string;
  root: string;
  browsers: string[];
  tags: Array<{ tag: string; count: number }>;
  tests: TestCase[];
}

export interface PreviewRow {
  project: string;
  stage: string;
  production: boolean;
  browsers: string[];
  tests: number;
  runs: number;
}

export interface DoctorCheck {
  status: 'ok' | 'warn' | 'fail';
  message: string;
  detail?: string;
  hint?: string;
  help?: string;
}

export type DoctorItem =
  | { kind: 'section'; title: string; checks: DoctorCheck[] }
  | { kind: 'stage'; name: string; description?: string; facts: Array<[string, string]> }
  | { kind: 'check'; check: DoctorCheck };

export interface DoctorReport {
  items: DoctorItem[];
  problems: number;
  warnings: number;
}

export interface Lane extends Counts {
  name: string;
  total: number;
}

export interface LiveRun {
  project: string;
  stage: string;
  status: 'starting' | 'running' | 'done';
  startedAt: number;
  duration?: number;
  exitCode?: number;
  total: number;
  lanes: Lane[];
  running: Array<{
    id: string;
    title: string;
    location: string;
    project: string;
    retry: number;
    startedAt: number;
  }>;
  failures: Array<{ title: string; location: string; project: string; error?: string }>;
  retries: number;
}

export interface TaskInfo {
  id: number;
  kind: 'run' | 'debug';
  title: string;
  project: string;
  stage?: string;
  command?: string;
  status: 'running' | 'done' | 'stopped' | 'failed';
  startedAt: number;
  endedAt?: number;
  exitCode?: number;
  error?: string;
}

export interface TaskSnapshot {
  task?: TaskInfo;
  dashboard: { runs: LiveRun[]; log: string[]; partial: string; finished: boolean };
}

export interface AgentInfo {
  name: string;
  shortcut: string;
  title: string;
  hint: string;
  ask?: string;
  project: boolean;
}

export interface ChatTool {
  id: string;
  title: string;
  kind?: string;
  status: 'pending' | 'in_progress' | 'completed' | 'failed';
  command?: string;
  files: string[];
  diffs: Array<{ path: string; oldText?: string; newText: string }>;
}

export interface FormField {
  name: string;
  kind: 'select' | 'confirm' | 'text' | 'number';
  message: string;
  hint?: string;
  options?: string[];
  initial?: unknown;
  required: boolean;
}

export type ChatItem =
  | { id: number; kind: 'user' | 'agent' | 'warning'; text: string }
  | { id: number; kind: 'tool'; tool: ChatTool }
  | {
      id: number;
      kind: 'permission';
      tool: ChatTool;
      choices: Array<{ value: string; label: string }>;
      answer?: string;
    }
  | { id: number; kind: 'question'; message: string; fields: FormField[]; answer?: 'accepted' | 'declined' };

export type NextStep = { label: string; agent: string; input: string } | { label: string; run: string[] };

export interface ChatState {
  id: number;
  agent: string;
  title: string;
  project?: string;
  status: 'starting' | 'working' | 'waiting' | 'idle' | 'ended' | 'failed';
  items: ChatItem[];
  changedFiles?: string[];
  next?: NextStep[];
  sessionId?: string;
  error?: string;
  audit?: string;
}

/** What starting a chat sends. */
export interface ChatStart {
  agent: string;
  project?: string;
  input?: string;
  libraryCases?: boolean;
}

/** What starting a run or a debug session sends. */
export interface RunBody {
  stage: string;
  browsers?: string[];
  tags?: string[];
  lastFailed?: boolean;
  target?: string;
  targets?: string[];
  confirm?: string;
}

/** An error answer of the API; `status` 401 means the browser is not signed in, 409 a confirmation is missing. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {
    credentials: 'same-origin',
    ...init,
    headers: { Accept: 'application/json', ...(init.headers ?? {}) },
  });
  if (!response.ok) {
    let body: Record<string, unknown> = {};
    try {
      body = (await response.json()) as Record<string, unknown>;
    } catch {
      // not JSON
    }
    const { error, ...extra } = body;
    throw new ApiError(response.status, typeof error === 'string' ? error : response.statusText, extra);
  }
  return (await response.json()) as T;
}

const get = <T>(path: string) => call<T>(path);

const post = <T>(path: string, body: unknown) =>
  call<T>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

const projectPath = (project: string, rest: string) => `/api/projects/${encodeURIComponent(project)}/${rest}`;

export const api = {
  session: () => get<SessionInfo>('/api/session'),
  stages: (project: string) => get<StageInfo[]>(`/api/projects/${encodeURIComponent(project)}/stages`),
  results: () => get<RunInfo[]>('/api/results'),
  overview: (project: string, refresh = false) =>
    get<OverviewInfo>(projectPath(project, `overview${refresh ? '?refresh=1' : ''}`)),
  preview: (project: string, query: { stage: string; browsers: string[]; tags: string[] }) =>
    get<PreviewRow[]>(
      projectPath(
        project,
        `preview?${new URLSearchParams({ stage: query.stage, browsers: query.browsers.join(','), tags: query.tags.join(',') })}`,
      ),
    ),
  doctor: (project: string, stage: string | undefined, setup: boolean) =>
    get<DoctorReport>(
      projectPath(
        project,
        `doctor?${new URLSearchParams({ ...(stage ? { stage } : {}), ...(setup ? { setup: '1' } : {}) })}`,
      ),
    ),
  task: () => get<TaskSnapshot>('/api/task'),
  startRun: (project: string, body: RunBody) => post<TaskInfo>(projectPath(project, 'runs'), body),
  startDebug: (project: string, body: RunBody) => post<TaskInfo>(projectPath(project, 'debug'), body),
  stopTask: () => post<{ stopped: boolean }>('/api/task/stop', {}),
  openReport: (project: string, stage: string, kind: 'serenity' | 'playwright') =>
    post<{ stage: string }>(projectPath(project, 'reports'), { stage, kind }),
  openTrace: (project: string, trace: string) =>
    post<{ opened: boolean }>(projectPath(project, 'traces'), { trace }),
  agents: () => get<AgentInfo[]>('/api/agents'),
  chat: () => get<{ chat: ChatState | null }>('/api/chat'),
  startChat: (body: ChatStart) => post<ChatState>('/api/chat', body),
  sendChat: (text: string) => post<{ sent: boolean }>('/api/chat/messages', { text }),
  answerChat: (
    item: number,
    answer: { value?: string; content?: Record<string, unknown>; decline?: boolean },
  ) => post<{ answered: boolean }>('/api/chat/answers', { item, ...answer }),
  cancelChat: () => post<{ cancelled: boolean }>('/api/chat/cancel', {}),
  endChat: () => post<{ chat: ChatState | null }>('/api/chat/end', {}),
  create: (body: Record<string, unknown>) => post<{ created: string[]; hint?: string }>('/api/create', body),
};

/** A link that opens a file at a line in VS Code (handled by VS Code's URL protocol, nothing runs on the server). */
export function editorLink(root: string, file: string, line?: number): string {
  const absolute = `${root.replaceAll('\\', '/').replace(/^\/+|\/+$/g, '')}/${file}`;
  return `vscode://file/${encodeURI(absolute)}${line ? `:${line}` : ''}`;
}

/** "1 test", "3 tests" – `count` with the word in the right number. */
export function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? '' : 's'}`;
}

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
