import type { RunBoard } from '@comdirect-qa/cova-engine/runProjects.js';
import {
  appendLog,
  applyEvent,
  beginRun,
  type DashboardState,
  endRun,
  finish,
  initialState,
} from '@comdirect-qa/cova-engine/model/dashboard.js';
import { stripAnsi } from '@comdirect-qa/cova-engine/ui/theme.js';

/** What the app shows of the task that runs (or ran last): a test run, a debug session, a trace … */
export interface TaskInfo {
  id: number;
  kind: 'run' | 'debug';
  /** e.g. `Run demo · demo` */
  title: string;
  project: string;
  stage?: string;
  /** The equivalent command line, so people learn the CLI on the way. */
  command?: string;
  status: 'running' | 'done' | 'stopped' | 'failed';
  startedAt: number;
  endedAt?: number;
  exitCode?: number;
  /** Why the task failed to start or crashed. */
  error?: string;
}

/** The live state the browser receives: the task and its live run (model/dashboard.ts). */
export interface TaskSnapshot {
  task?: TaskInfo;
  dashboard: DashboardState;
}

/** Thrown when a task is started while another one runs. */
export class TaskBusy extends Error {
  constructor(readonly running: TaskInfo) {
    super(`"${running.title}" is still running. Stop it first or wait until it ends.`);
  }
}

/** Exit code of a stopped run (like Ctrl+C). */
const STOPPED = 130;

/**
 * Runs one task at a time – a second run would fight over the same `target/` folder – and publishes its
 * live state: at most every `throttleMs` while it runs, at once when it starts and ends.
 */
export class TaskRunner {
  private task: TaskInfo | undefined;
  private dashboard: DashboardState = initialState();
  private controller: AbortController | undefined;
  private timer: NodeJS.Timeout | undefined;
  private work: Promise<void> = Promise.resolve();
  private nextId = 1;

  constructor(
    private readonly publish: (type: string, data: unknown) => void,
    private readonly throttleMs = 200,
  ) {}

  /** The task that is running, if any. */
  get running(): TaskInfo | undefined {
    return this.task?.status === 'running' ? this.task : undefined;
  }

  snapshot(): TaskSnapshot {
    return { ...(this.task ? { task: this.task } : {}), dashboard: this.dashboard };
  }

  /**
   * Starts `work` with a board that follows the run and a signal that stops it. Returns at once; the task ends
   * when `work` resolves (its exit code) or rejects.
   */
  start(
    info: Omit<TaskInfo, 'id' | 'status' | 'startedAt'>,
    work: (board: RunBoard, signal: AbortSignal) => Promise<number>,
  ): TaskInfo {
    if (this.running) {
      throw new TaskBusy(this.running);
    }
    const controller = new AbortController();
    this.controller = controller;
    this.task = { ...info, id: this.nextId++, status: 'running', startedAt: Date.now() };
    this.dashboard = initialState();
    const task = this.task;

    const board: RunBoard = {
      beginRun: (project, stage) => this.update(beginRun(this.dashboard, project, stage)),
      event: (event) => this.update(applyEvent(this.dashboard, event)),
      output: (chunk) => this.update(appendLog(this.dashboard, stripAnsi(chunk))),
      endRun: (exitCode) => this.update(endRun(this.dashboard, exitCode)),
    };

    this.flush();
    this.work = work(board, controller.signal).then(
      (exitCode) =>
        this.end(task, {
          exitCode,
          status: controller.signal.aborted || exitCode === STOPPED ? 'stopped' : 'done',
        }),
      (error: unknown) => this.end(task, { status: 'failed', error: (error as Error).message }),
    );
    return task;
  }

  /** Stops the running task; false when nothing runs. */
  stop(): boolean {
    if (!this.running || !this.controller) {
      return false;
    }
    this.controller.abort();
    return true;
  }

  /** Stops the running task and the timer – when the server closes; resolves when the task has ended. */
  async dispose(): Promise<void> {
    this.controller?.abort();
    await this.work;
    clearTimeout(this.timer);
  }

  private end(task: TaskInfo, result: Pick<TaskInfo, 'status' | 'exitCode' | 'error'>): void {
    if (this.task !== task) {
      return;
    }
    this.task = { ...task, ...result, endedAt: Date.now() };
    this.dashboard = finish(this.dashboard);
    this.flush();
  }

  private update(state: DashboardState): void {
    this.dashboard = state;
    if (!this.timer) {
      this.timer = setTimeout(() => this.flush(), this.throttleMs);
    }
  }

  private flush(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.publish('task', this.snapshot());
  }
}
