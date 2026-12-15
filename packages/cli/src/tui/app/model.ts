import type { ProjectOverview } from '../../commands/list.js';
import type { RunOptions } from '../../commands/run.js';
import type { ProjectInfo, ProjectSelection } from '../../workspace.js';

/** The screens of the app; every menu entry opens one, `live` follows a run, `home` is the start. */
export type ScreenId =
  | 'home'
  | 'run'
  | 'live'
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

export type Route = { id: Exclude<ScreenId, 'live'> } | { id: 'live'; run: RunRequest };

export interface ConfirmRequest {
  title: string;
  message: string;
  /** The person must type this text to confirm (production stages); otherwise y/n. */
  expect?: string;
  danger?: boolean;
  resolve: (confirmed: boolean) => void;
}

export type Overlay =
  | { kind: 'help' }
  | { kind: 'palette' }
  | { kind: 'project' }
  | { kind: 'stage' }
  | { kind: 'confirm'; request: ConfirmRequest };

export interface Toast {
  text: string;
  tone: 'info' | 'success' | 'warn' | 'error';
}

export interface AppState {
  selection: ProjectSelection;
  /** Project and stage chosen for this session (header pickers): forms start with them. */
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
}

/** Lines of captured console output kept. */
export const LOG_LINES = 500;

export function initialState(selection: ProjectSelection, lastRun?: string): AppState {
  const projects = selection.projects.length > 0 ? selection.projects : selection.candidates;
  return {
    selection,
    scope: { project: projects.length === 1 ? projects[0]!.name : undefined },
    route: { id: 'home' },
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

/** Opens a screen and moves the focus to it – refused while a task runs (one task at a time). */
export function navigate(state: AppState, route: Route): AppState {
  if (state.busy && route.id !== 'live') {
    return { ...state, toast: { text: `${state.busy} – wait for it or stop it with Ctrl+C.`, tone: 'warn' } };
  }
  return { ...state, route, focus: 'content', overlay: undefined, toast: undefined };
}

/** Back to the menu; while a task runs the focus stays with it. */
export function focusMenu(state: AppState): AppState {
  return state.busy ? state : { ...state, focus: 'menu' };
}

export function focusContent(state: AppState): AppState {
  return state.route.id === 'home' ? state : { ...state, focus: 'content' };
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
