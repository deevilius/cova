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
  group: 'analysis' | 'automation';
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
  gherkin?: boolean;
  /** With `libraryCases`: the Jira ticket every case names. */
  ticket?: string;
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

// ---------------------------------------------------------------------------------------------------------------
// quality: connections, test library, releases (packages/cli/src/server/quality.ts)

export type Service = 'jira' | 'octane' | 'jenkins' | 'confluence';

export interface ServiceState {
  service: Service;
  title: string;
  purpose: string;
  fields: Array<{
    variable: string;
    label: string;
    placeholder: string;
    kind: 'url' | 'id' | 'text';
    optional?: boolean;
    value?: string;
    source?: 'environment' | '.env' | 'settings';
  }>;
  secret: { variable: string; label: string; help: string; set: boolean; source?: string };
  configured: boolean;
}

export interface ConnectionsInfo {
  services: ServiceState[];
  store: { kind: 'credential manager' | 'file'; location?: string; warning?: string };
  settingsFile: string;
}

export type CaseStatus = 'draft' | 'reviewed' | 'published' | 'obsolete';
export type CaseKind = 'manual' | 'automated' | 'both';
export type CasePriority = 'low' | 'medium' | 'high' | 'critical';
export type ResultStatus = 'passed' | 'failed' | 'flaky' | 'skipped';

export interface CaseResult {
  status: ResultStatus;
  stage: string;
  finished: number;
  test: string;
}

export interface LibraryCase {
  id: string;
  title: string;
  capability: string;
  kind: CaseKind;
  priority: CasePriority;
  regression: boolean;
  status: CaseStatus;
  specs: Array<{ file: string; test?: string }>;
  octane?: string;
  octaneHash?: string;
  tags: string[];
  jira: string[];
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
  gherkin?: string;
  file: string;
  hash: string;
  drift: boolean;
  local?: CaseResult;
}

export interface Capability {
  name: string;
  title: string;
  jira: { components: string[]; labels: string[] };
  confluence: string[];
}

export interface QaProblem {
  file: string;
  level: 'error' | 'warning';
  message: string;
}

export interface LibraryInfo {
  project: string;
  exists: boolean;
  prefix: string;
  nextId: string;
  capabilities: Capability[];
  cases: LibraryCase[];
  problems: QaProblem[];
  octaneLink?: string;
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
}

export interface Release {
  version: string;
  jira?: string;
  stage?: string;
  created?: string;
  notes?: string;
  tickets: string[];
  cases: string[];
  file: string;
}

export interface FixVersion {
  id: string;
  name: string;
  description?: string;
  released: boolean;
  archived: boolean;
  releaseDate?: string;
}

export interface ScopeTicket {
  key: string;
  summary: string;
  status: string;
  done: boolean;
  components: string[];
  labels: string[];
  url: string;
  capabilities: string[];
}

export interface ScopeSuggestion {
  jira: string;
  version: string;
  tickets: ScopeTicket[];
  capabilities: Array<{
    project: string;
    capability: string;
    title: string;
    tickets: string[];
    cases: string[];
    confluence: string[];
  }>;
  suggested: string[];
  unmapped: string[];
}

export type GateStatus = 'pass' | 'warn' | 'fail' | 'skip';

export interface GateCheck {
  id: string;
  title: string;
  status: GateStatus;
  detail: string;
  items: string[];
}

export interface TraceRow {
  id: string;
  project: string;
  title: string;
  capability: string;
  kind: string;
  priority: string;
  status: string;
  octane?: string;
  drift: boolean;
  specs: string[];
  tickets: string[];
  requirements: string[];
  local?: CaseResult;
  octaneRun?: { status: string; started?: string; environment: string[] };
  defects: Array<{
    id: string;
    name: string;
    phase: string;
    severity?: string;
    url: string;
    blocking: boolean;
  }>;
}

export interface GateResult {
  verdict: 'go' | 'no-go' | 'incomplete';
  checks: GateCheck[];
  rows: TraceRow[];
  tickets: ScopeTicket[];
}

export interface JenkinsInfo {
  job?: string;
  builds: Array<{
    number: number;
    status: string;
    started: string;
    durationMs: number;
    url: string;
    displayName?: string;
  }>;
  summary?: { passed: number; failed: number; skipped: number };
  error?: string;
}

export type ManualState = 'not-in-octane' | 'not-run' | 'open' | 'passed' | 'failed' | 'blocked';

export interface ManualRun {
  id: string;
  status: string;
  started?: string;
  release?: string;
  environment: string[];
  onStage: boolean;
  url?: string;
}

export interface ManualCase {
  id: string;
  project: string;
  title: string;
  capability: string;
  priority: string;
  status: string;
  octane?: string;
  drift: boolean;
  testUrl?: string;
  preconditions: string[];
  steps: string[];
  expectedResults: string[];
  file: string;
  state: ManualState;
  run?: ManualRun;
  runs: ManualRun[];
}

export interface ManualInfo {
  scope: string;
  stage?: string;
  octane: 'connected' | 'not connected';
  error?: string;
  cases: ManualCase[];
  counts: Record<ManualState, number>;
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
  connections: () => get<ConnectionsInfo>('/api/connections'),
  saveConnection: (service: Service, values: Record<string, string>, secret?: string) =>
    post<ConnectionsInfo>('/api/connections', { service, values, ...(secret ? { secret } : {}) }),
  testConnection: (service: Service) => post<{ message: string }>('/api/connections/test', { service }),
  forgetConnection: (service: Service) => post<ConnectionsInfo>('/api/connections/forget', { service }),
  library: (project: string) => get<LibraryInfo>(projectPath(project, 'library')),
  saveCase: (project: string, body: CaseBody) =>
    post<{ id: string; file: string }>(projectPath(project, 'library/cases'), body),
  publishCase: (project: string, id: string) =>
    post<{ id: string; created: boolean; url: string; file: string }>(
      projectPath(project, 'library/publish'),
      { id },
    ),
  releases: () => get<{ releases: Release[]; problems: QaProblem[] }>('/api/releases'),
  fixVersions: (project?: string) =>
    get<{ project: string; versions: FixVersion[] }>(
      `/api/jira/versions${project ? `?${new URLSearchParams({ project })}` : ''}`,
    ),
  suggestScope: (jira: string, version: string) =>
    post<ScopeSuggestion>('/api/releases/suggest', { jira, version }),
  saveRelease: (release: Omit<Release, 'file'>) => post<{ file: string }>('/api/releases', release),
  gate: (version: string) =>
    get<GateResult & { release: Release; markdown: string }>(
      `/api/releases/gate?${new URLSearchParams({ version })}`,
    ),
  myTickets: (fixVersion?: string) =>
    get<MyTicketsInfo>(`/api/tickets${fixVersion ? `?${new URLSearchParams({ fixVersion })}` : ''}`),
  ticket: (key: string) => get<TicketDetail>(`/api/tickets/${encodeURIComponent(key)}`),
  trace: () => get<GateResult>('/api/trace'),
  jenkins: () => get<JenkinsInfo>('/api/jenkins'),
  manual: (query: { version?: string; stage?: string }) => {
    const params = new URLSearchParams();
    if (query.version) {
      params.set('version', query.version);
    }
    if (query.stage) {
      params.set('stage', query.stage);
    }
    const search = params.toString();
    return get<ManualInfo>(`/api/manual${search ? `?${search}` : ''}`);
  },
};

/** A Confluence page linked to an epic – the business requirement (FA) of a ticket. */
export interface RequirementPage {
  title: string;
  url: string;
}

/** A Jira ticket of the tester – assigned or as test lead – with its FA and its progress along the lifecycle. */
export interface MyTicket {
  key: string;
  summary: string;
  type?: string;
  status: string;
  done: boolean;
  url: string;
  fixVersions: string[];
  epic?: string;
  requirements: RequirementPage[];
  progress: { cases: number; inOctane: number; automated: number };
}

export interface MyTicketsInfo {
  field: string;
  project?: string;
  fixVersion?: string;
  tickets: MyTicket[];
  warning?: string;
}

/** Whether to automate a case: its points by requirements/automation-criteria.md, or why it stays manual. */
export interface AutomationSuggestion {
  id: string;
  score: number;
  reasons: string[];
  excluded?: string;
  suggested: boolean;
}

/** One ticket in its workspace (`GET /api/tickets/<key>`). */
export interface TicketDetail {
  ticket: MyTicket;
  description: string;
  cases: Array<LibraryCase & { project: string }>;
  automation: AutomationSuggestion[];
  octaneLink?: string;
  warning?: string;
}

/** The next lifecycle step of a ticket: design cases, publish them to Octane, automate a selection – or done. */
export function nextStep(progress: MyTicket['progress']): 'Design' | 'Publish' | 'Automate' | 'Verify' {
  if (progress.cases === 0) {
    return 'Design';
  }
  if (progress.inOctane < progress.cases) {
    return 'Publish';
  }
  return progress.automated === 0 ? 'Automate' : 'Verify';
}

/** A Markdown or YAML file of the repository (`GET /api/files`). */
export interface RepoFile {
  path: string;
  content: string;
  /** Version of the content – a save names it, so it never overwrites a newer one. */
  hash: string;
  /** Markdown in qa/ of a project: Studio lets the tester edit it. */
  editable: boolean;
}

export interface SavedFile {
  path: string;
  hash: string;
  /** What `cova qa check` says about the saved file. */
  problems: QaProblem[];
}

export type SyncState = 'off' | 'synced' | 'pending' | 'syncing' | 'paused' | 'offline' | 'error';

/** Where the sync of the tester's work stands (`GET /api/sync`, `sync` events). */
export interface SyncStatus {
  enabled: boolean;
  state: SyncState;
  branch?: string;
  base: string;
  ahead: number;
  pending: number;
  outside: string[];
  conflicts: string[];
  message?: string;
  lastSync?: number;
  prUrl?: string;
}

export const fileApi = {
  read: (path: string) => get<RepoFile>(`/api/files?${new URLSearchParams({ path })}`),
  save: (path: string, content: string, hash: string) =>
    post<SavedFile>('/api/files', { path, content, hash }),
};

export const syncApi = {
  status: () => get<SyncStatus>('/api/sync'),
  act: (action: 'sync' | 'enable' | 'disable') => post<SyncStatus>('/api/sync', { action }),
  report: () => get<{ report: string }>('/api/sync/report'),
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
