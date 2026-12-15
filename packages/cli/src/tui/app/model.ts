import type { ProjectOverview } from '../../commands/list.js';
import type { AgentName } from '../../commands/agent.js';
import type { RunOptions } from '../../commands/run.js';
import type { ProjectInfo, ProjectSelection } from '../../workspace.js';

/**
 * The screens of the app; every menu entry opens one, `live` follows a run, `chat` talks to an agent, `start` chooses
 * the project and stage of the session, `home` is the first screen after that.
 */
export type ScreenId =
  | 'start'
  | 'home'
  | 'run'
  | 'live'
  | 'chat'
  | 'browse'
  | 'results'
  | 'tree'
  | 'debug'
  | 'ui'
  | 'record'
  | 'doctor'
  | 'new'
  | 'agent'
  | 'docs'
  | 'log';

/** What a live run screen runs. */
export interface RunRequest {
  projects: ProjectInfo[];
  options: RunOptions;
  /** Counts up with every request, so the same run started twice is two runs. */
  id: number;
}

/** What a chat screen talks to: an agent, the project it works on and the first input. */
export interface ChatRoute {
  agent: AgentName;
  project?: ProjectInfo;
  input: string;
  /** Counts up with every chat, like {@link RunRequest.id}. */
  id: number;
}

/** The start screen; `back` is the screen to return to with Esc (when the person switches the project). */
export interface StartRoute {
  id: 'start';
  back?: Route;
}

export type Route =
  | { id: Exclude<ScreenId, 'live' | 'chat' | 'start'> }
  | StartRoute
  | { id: 'live'; run: RunRequest }
  | { id: 'chat'; chat: ChatRoute };

export interface ConfirmRequest {
  title: string;
  message: string;
  /** The person must type this text to confirm (production stages); otherwise y/n. */
  expect?: string;
  danger?: boolean;
  resolve: (confirmed: boolean) => void;
}

export type Overlay =
  { kind: 'help' } | { kind: 'palette' } | { kind: 'stage' } | { kind: 'confirm'; request: ConfirmRequest };

export interface Toast {
  text: string;
  tone: 'info' | 'success' | 'warn' | 'error';
}

export interface AppState {
  selection: ProjectSelection;
  /**
   * Project and stage of the session, chosen on the start screen: every screen works in this project and starts
   * with this stage. Until they are chosen, they are what the start screen pre-selects.
   */
  scope: { project?: string; stage?: string };
  route: Route;
  focus: 'menu' | 'content';
  /** Index of the highlighted menu entry. */
  menuCursor: number;
  overlay?: Overlay;
  /** Set while a task runs: the menu is locked until it is done. */
  busy?: string;
  toast?: Toast;
  /** Key hints of the screen, shown in the status bar while it has the focus. */
  hints?: string;
  /** Console output captured while the app owns the screen (newest last). */
  log: string[];
  /** One line about the most recent run, for the sidebar and home. */
  lastRun?: string;
  /** State of screens that survives leaving and coming back (form values, cursors). */
  screens: Record<string, unknown>;
  /** Test lists of projects, read once per session (reading takes a few seconds). */
  overviews: Record<string, ProjectOverview>;
  /** Run requests started so far (for {@link RunRequest.id}). */
  runs: number;
  /** Set when the app should end. */
  exit?: { code: number };
  /** Title of the open screen, shown in the frame around it (screens set it with `<Title>`). */
  frame?: FrameTitle;
  /** Production stages the session's project and stage reach – the header turns into a warning then. */
  production?: string[];
}

export interface FrameTitle {
  title: string;
  subtitle?: string;
}

/** Lines of captured console output kept. */
export const LOG_LINES = 500;

/** Project and stage of the last session (see `Memory.session`). */
export interface SessionMemory {
  project?: string;
  stage?: string;
}

/**
 * The project the selection fixes – started inside a project folder, with one `--project`, or a workspace with
 * only one project: the start screen then only asks for the stage.
 */
export function fixedProject(selection: ProjectSelection): ProjectInfo | undefined {
  if (selection.projects.length === 1) {
    return selection.projects[0];
  }
  return selection.projects.length === 0 && selection.candidates.length === 1
    ? selection.candidates[0]
    : undefined;
}

/** The app opens on the start screen, with the project and stage of the last session pre-selected. */
export function initialState(
  selection: ProjectSelection,
  lastRun?: string,
  remembered: SessionMemory = {},
): AppState {
  const known = [...selection.projects, ...selection.candidates].some(
    (project) => project.name === remembered.project,
  );
  const project = fixedProject(selection)?.name ?? (known ? remembered.project : undefined);
  return {
    selection,
    scope: { project, stage: project && project === remembered.project ? remembered.stage : undefined },
    route: { id: 'start' },
    focus: 'menu',
    menuCursor: 0,
    log: [],
    lastRun,
    screens: {},
    overviews: {},
    runs: 0,
  };
}

/** All projects of the workspace that can be chosen. */
export function allProjects(state: AppState): ProjectInfo[] {
  const { projects, candidates } = state.selection;
  return projects.length > 0 && candidates.length === 0
    ? projects
    : uniqueProjects([...projects, ...candidates]);
}

function uniqueProjects(projects: ProjectInfo[]): ProjectInfo[] {
  return [...new Map(projects.map((project) => [project.name, project])).values()];
}

/** The project of the session, if one is chosen. */
export function scopedProject(state: AppState): ProjectInfo | undefined {
  return allProjects(state).find((project) => project.name === state.scope.project);
}

/** The projects the screens work with: only the one of the session. */
export function sessionProjects(state: AppState): ProjectInfo[] {
  const scoped = scopedProject(state);
  return scoped ? [scoped] : [];
}

/**
 * Starts the session in a project and stage and opens the home screen with the menu focused. Another project
 * forgets what the screens kept (form values, cursors) – it belonged to the old project.
 */
export function startSession(state: AppState, project: string, stage: string | undefined): AppState {
  const changed = project !== state.scope.project;
  const opened = navigate(
    { ...state, scope: { project, stage }, screens: changed ? {} : state.screens },
    { id: 'home' },
  );
  return opened.route.id === 'home' ? { ...opened, focus: 'menu', menuCursor: 0 } : opened;
}

/** Back to the start screen to choose another project or stage; Esc there returns to the screen open now. */
export function switchSession(state: AppState): AppState {
  const back = state.route.id === 'start' ? state.route.back : state.route;
  return navigate(state, { id: 'start', back });
}

/** Opens a screen and moves the focus to it – refused while a task runs (one task at a time). */
export function navigate(state: AppState, route: Route): AppState {
  if (state.busy && route.id !== 'live') {
    return { ...state, toast: { text: `${state.busy} – wait for it or stop it with Ctrl+C.`, tone: 'warn' } };
  }
  return { ...state, route, focus: 'content', overlay: undefined, toast: undefined, frame: undefined };
}

export function setFrame(state: AppState, frame: FrameTitle | undefined): AppState {
  return state.frame?.title === frame?.title && state.frame?.subtitle === frame?.subtitle
    ? state
    : { ...state, frame };
}

export function setProduction(state: AppState, production: string[]): AppState {
  return (state.production ?? []).join() === production.join() ? state : { ...state, production };
}

/** Back to the menu; while a task runs the focus stays with it. */
export function focusMenu(state: AppState): AppState {
  return state.busy ? state : { ...state, focus: 'menu' };
}

export function focusContent(state: AppState): AppState {
  return state.route.id === 'home' || state.route.id === 'start' ? state : { ...state, focus: 'content' };
}

export function moveMenu(state: AppState, delta: number, entries: number): AppState {
  if (entries === 0) {
    return state;
  }
  return { ...state, menuCursor: (state.menuCursor + delta + entries) % entries };
}

export function setBusy(state: AppState, busy: string | undefined): AppState {
  return { ...state, busy };
}

export function openOverlay(state: AppState, overlay: Overlay): AppState {
  return { ...state, overlay };
}

export function closeOverlay(state: AppState): AppState {
  return { ...state, overlay: undefined };
}

/** Sets the project of the session; a stage the new project may not have is dropped. */
export function setProject(state: AppState, project: string | undefined): AppState {
  return {
    ...state,
    scope: { project, stage: project === state.scope.project ? state.scope.stage : undefined },
  };
}

export function setStage(state: AppState, stage: string | undefined): AppState {
  return { ...state, scope: { ...state.scope, stage } };
}

export function setHints(state: AppState, hints: string | undefined): AppState {
  return state.hints === hints ? state : { ...state, hints };
}

export function setToast(state: AppState, toast: Toast | undefined): AppState {
  return { ...state, toast };
}

/** Adds console output, line by line, keeping the newest {@link LOG_LINES}. */
export function appendLog(state: AppState, text: string): AppState {
  const lines = text.replace(/\r/g, '').split('\n');
  return { ...state, log: [...state.log, ...lines].slice(-LOG_LINES) };
}

/** The agent whose screen is open (its form or a chat with it), if any. */
export function openAgentOf(state: AppState): AgentName | undefined {
  if (state.route.id === 'chat') {
    return state.route.chat.agent;
  }
  if (state.route.id === 'agent') {
    return ((state.screens['agent.values'] as { agent?: AgentName } | undefined)?.agent ??
      'planner') as AgentName;
  }
  return undefined;
}

/** Opens the form of an agent; `values` pre-fills it (e.g. the spec to heal), the project of the form stays. */
export function openAgent(state: AppState, agent: AgentName, values: Record<string, string> = {}): AppState {
  const before = state.screens['agent.values'] as { project?: string } | undefined;
  const project = before?.project !== undefined ? { project: before.project } : {};
  return navigate(setScreenState(state, 'agent.values', { ...project, ...values, agent }), { id: 'agent' });
}

export function setScreenState(state: AppState, key: string, value: unknown): AppState {
  return { ...state, screens: { ...state.screens, [key]: value } };
}

export function addOverview(state: AppState, overview: ProjectOverview): AppState {
  return { ...state, overviews: { ...state.overviews, [overview.project.name]: overview } };
}

/** A new run request for the live screen. */
export function startRun(state: AppState, projects: ProjectInfo[], options: RunOptions): AppState {
  const runs = state.runs + 1;
  return navigate({ ...state, runs }, { id: 'live', run: { projects, options, id: runs } });
}

/** A new chat with an agent. */
export function startChat(state: AppState, chat: Omit<ChatRoute, 'id'>): AppState {
  const runs = state.runs + 1;
  return navigate({ ...state, runs }, { id: 'chat', chat: { ...chat, id: runs } });
}
