import type {
  BugDraft,
  FailedTest as ContractFailedTest,
  Insights,
  AgentInfo,
  ChatState,
  ConnectionsInfo,
  Counts,
  DoctorReport,
  FixVersion,
  JenkinsInfo,
  LibraryInfo,
  MyTicket,
  MyTicketsInfo,
  OverviewInfo,
  PreviewRow,
  RepoFile,
  RunInfo,
  SavedFile,
  Service,
  SessionInfo,
  StagesInfo,
  SyncStatus,
  TaskInfo,
  TaskSnapshot,
  TestCaseKind as CaseKind,
  TestCasePriority as CasePriority,
  TestCaseStatus as CaseStatus,
  TicketDetail,
} from '@comdirect-qa/cova-server/contract.js';

/** The JSON shapes of the local API – defined once, by the server (`packages/server/src/contract.ts`). */
export type {
  AgentInfo,
  AutomationSuggestion,
  Capability,
  CaseResult,
  ChatItem,
  ChatState,
  ChatTool,
  ConnectionsInfo,
  Counts,
  DoctorCheck,
  DoctorItem,
  DoctorReport,
  EnvironmentSummary as StageInfo,
  BugDraft,
  FailureKind,
  Insights,
  FixVersion,
  FormField,
  JenkinsInfo,
  Lane,
  LibraryCaseInfo as LibraryCase,
  LibraryInfo,
  LiveRun,
  MyTicket,
  MyTicketsInfo,
  NextStep,
  OverviewInfo,
  PreviewRow,
  QaProblem,
  RepoFile,
  RequirementPage,
  RunInfo,
  SavedFile,
  Service,
  ServiceState,
  SessionInfo,
  StagesInfo,
  SyncState,
  SyncStatus,
  TaskInfo,
  TaskSnapshot,
  TestCase,
  TestCaseKind as CaseKind,
  TestCasePriority as CasePriority,
  TestCaseStatus as CaseStatus,
  TicketDetail,
} from '@comdirect-qa/cova-server/contract.js';

/** A failed or flaky test; the server drafts a bug ticket for a failed one. */
export type FailedTest = ContractFailedTest & { draft?: BugDraft };

/** What starting a chat sends. */
export interface ChatStart {
  agent: string;
  project?: string;
  input?: string;
  libraryCases?: boolean;
  gherkin?: boolean;
  /** With `libraryCases`: the Jira ticket every case names. */
  ticket?: string;
}

/** What starting a run or a debug session sends. */
export interface RunBody {
  stage: string;
  browsers?: string[];
  tags?: string[];
  domains?: string[];
  lastFailed?: boolean;
  target?: string;
  targets?: string[];
  confirm?: string;
}

/** What saving a case sends; without `id` a new case is created with the next free id. */
export interface CaseBody {
  id?: string;
  title: string;
  capability: string;
  kind: CaseKind;
  priority: CasePriority;
  regression: boolean;
  status: CaseStatus;
  specs: string[];
  tags: string[];
  jira: string[];
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
  gherkin?: string;
  /** The project's own fields and sections (`testCase` in cova.rules.ts). */
  fields?: Record<string, string | string[]>;
  sections?: Record<string, string[]>;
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

/** The service to connect first, when that is why a request failed. */
export const missingConnection = (error: unknown): Service | undefined =>
  error instanceof ApiError && typeof error.extra.connect === 'string'
    ? (error.extra.connect as Service)
    : undefined;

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
  stages: (project: string, stage?: string) =>
    get<StagesInfo>(projectPath(project, `stages${stage ? `?${new URLSearchParams({ stage })}` : ''}`)),
  results: () => get<RunInfo[]>('/api/results'),
  overview: (project: string, refresh = false) =>
    get<OverviewInfo>(projectPath(project, `overview${refresh ? '?refresh=1' : ''}`)),
  preview: (
    project: string,
    query: { stage: string; browsers: string[]; tags: string[]; domains: string[] },
  ) =>
    get<PreviewRow[]>(
      projectPath(
        project,
        `preview?${new URLSearchParams({ stage: query.stage, browsers: query.browsers.join(','), tags: query.tags.join(','), domains: query.domains.join(',') })}`,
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
  connections: () => get<ConnectionsInfo>('/api/connections'),
  saveConnection: (service: Service, values: Record<string, string>, secret?: string) =>
    post<ConnectionsInfo>('/api/connections', { service, values, ...(secret ? { secret } : {}) }),
  testConnection: (service: Service) => post<{ message: string }>('/api/connections/test', { service }),
  forgetConnection: (service: Service) => post<ConnectionsInfo>('/api/connections/forget', { service }),
  library: (project: string) => get<LibraryInfo>(projectPath(project, 'library')),
  saveCase: (project: string, body: CaseBody) =>
    post<{ id: string; file: string }>(projectPath(project, 'library/cases'), body),
  publishCase: (project: string, id: string) =>
    post<{ id: string; created: boolean; replaced?: string; url: string; file: string }>(
      projectPath(project, 'library/publish'),
      { id },
    ),
  insights: (project: string) => get<Insights>(projectPath(project, 'insights')),
  quarantine: (
    project: string,
    body: { test: string; release: true } | { test: string; reason: string; days: number; jira?: string },
  ) => post<Insights>(projectPath(project, 'quarantine'), body),
  fixVersions: (project?: string) =>
    get<{ project: string; versions: FixVersion[] }>(
      `/api/jira/versions${project ? `?${new URLSearchParams({ project })}` : ''}`,
    ),
  myTickets: (fixVersion?: string) =>
    get<MyTicketsInfo>(`/api/tickets${fixVersion ? `?${new URLSearchParams({ fixVersion })}` : ''}`),
  ticket: (key: string) => get<TicketDetail>(`/api/tickets/${encodeURIComponent(key)}`),
  jenkins: () => get<JenkinsInfo>('/api/jenkins'),
};

/** The next lifecycle step of a ticket: design and review cases, publish them, automate a selection – or done. */
export function nextStep(progress: MyTicket['progress']): 'Design' | 'Publish' | 'Automate' | 'Verify' {
  if (progress.cases === 0 || progress.drafts > 0) {
    return 'Design';
  }
  if (progress.inOctane < progress.forOctane) {
    return 'Publish';
  }
  return progress.automated === 0 ? 'Automate' : 'Verify';
}

export const fileApi = {
  read: (path: string) => get<RepoFile>(`/api/files?${new URLSearchParams({ path })}`),
  save: (path: string, content: string, hash: string) =>
    post<SavedFile>('/api/files', { path, content, hash }),
};

export const practiceApi = {
  /** Opens the practice mode in a window of its own; `loginUrl` when Studio was told to open nothing. */
  start: () => post<{ loginUrl?: string }>('/api/practice/start', {}),
  end: () => post<{ ended: boolean }>('/api/practice/end', {}),
};

export const syncApi = {
  status: () => get<SyncStatus>('/api/sync'),
  act: (action: 'sync' | 'enable' | 'disable') => post<SyncStatus>('/api/sync', { action }),
  report: () => get<{ report: string }>('/api/sync/report'),
  /** Saves the current work and switches to the branch `ticket/<key>`. */
  ticket: (key: string) => post<SyncStatus>('/api/sync', { action: 'ticket', key }),
};

/** URL of a picture of the repository, e.g. a screenshot in an exploration report. */
export function rawFileUrl(path: string): string {
  return `/api/files/raw?${new URLSearchParams({ path })}`;
}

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
