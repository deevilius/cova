import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react';

import { api, ApiError, type RunBody, type TaskInfo, type TaskSnapshot } from './api';
import { navigate } from './routes';

/** The running (or last) task, and how to start and stop one – shared by every screen. */
export interface Tasks {
  snapshot: TaskSnapshot | undefined;
  /** Whether a task runs right now – the app starts no second one, like the terminal app. */
  busy: boolean;
  /** Starts a run or a debug session; asks to type the stage name first on a production stage. */
  start(kind: 'run' | 'debug', project: string, body: RunBody): Promise<TaskInfo | undefined>;
  stop(): Promise<void>;
  /** Last error of starting or stopping, shown by the screen that started it. */
  error: string | undefined;
}

const TaskContext = createContext<Tasks | undefined>(undefined);

/** Follows the server's live events (`/api/events`), falling back to the last state the API knows. */
function useTaskSnapshot(): [TaskSnapshot | undefined, (snapshot: TaskSnapshot) => void] {
  const [snapshot, setSnapshot] = useState<TaskSnapshot>();
  useEffect(() => {
    let open = true;
    api.task().then(
      (loaded) => open && setSnapshot((current) => current ?? loaded),
      () => {},
    );
    if (typeof EventSource === 'undefined') {
      return () => {
        open = false;
      };
    }
    const source = new EventSource('/api/events');
    source.addEventListener('task', (event) => {
      setSnapshot(JSON.parse((event as MessageEvent<string>).data) as TaskSnapshot);
    });
    return () => {
      open = false;
      source.close();
    };
  }, []);
  return [snapshot, setSnapshot];
}

interface Pending {
  kind: 'run' | 'debug';
  project: string;
  body: RunBody;
  stage: string;
  resolve: (task: TaskInfo | undefined) => void;
}

export function TaskProvider({ children }: { children: ReactNode }) {
  const [snapshot] = useTaskSnapshot();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState<Pending>();

  const send = useCallback(async (kind: 'run' | 'debug', project: string, body: RunBody) => {
    setError(undefined);
    const task = await (kind === 'run' ? api.startRun(project, body) : api.startDebug(project, body));
    navigate('/run');
    return task;
  }, []);

  const start = useCallback(
    async (kind: 'run' | 'debug', project: string, body: RunBody) => {
      try {
        return await send(kind, project, body);
      } catch (failure) {
        if (
          failure instanceof ApiError &&
          failure.status === 409 &&
          typeof failure.extra.production === 'string'
        ) {
          const stage = failure.extra.production;
          return new Promise<TaskInfo | undefined>((resolve) =>
            setPending({ kind, project, body, stage, resolve }),
          );
        }
        setError((failure as Error).message);
        return undefined;
      }
    },
    [send],
  );

  const stop = useCallback(async () => {
    try {
      await api.stopTask();
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  const busy = snapshot?.task?.status === 'running';

  return (
    <TaskContext.Provider value={{ snapshot, busy, start, stop, error }}>
      {children}
      {pending ? (
        <ProductionDialog
          stage={pending.stage}
          onCancel={() => {
            pending.resolve(undefined);
            setPending(undefined);
          }}
          onConfirm={async (typed) => {
            setPending(undefined);
            try {
              pending.resolve(await send(pending.kind, pending.project, { ...pending.body, confirm: typed }));
            } catch (failure) {
              setError((failure as Error).message);
              pending.resolve(undefined);
            }
          }}
        />
      ) : null}
    </TaskContext.Provider>
  );
}

/** The tasks of the app; only inside {@link TaskProvider}. */
export function useTasks(): Tasks {
  const tasks = useContext(TaskContext);
  if (!tasks) {
    throw new Error('useTasks outside of TaskProvider');
  }
  return tasks;
}

/** Asks to type the name of a production stage before anything starts there – the server checks it again. */
export function ProductionDialog({
  stage,
  onCancel,
  onConfirm,
}: {
  stage: string;
  onCancel: () => void;
  onConfirm: (typed: string) => void;
}) {
  const [typed, setTyped] = useState('');
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <div className="overlay" role="presentation" onMouseDown={onCancel}>
      <form
        className="dialog danger"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="production-title"
        onMouseDown={(event) => event.stopPropagation()}
        onSubmit={(event) => {
          event.preventDefault();
          if (typed.trim() === stage) {
            onConfirm(typed.trim());
          }
        }}
      >
        <h2 id="production-title">{stage} is a production stage</h2>
        <p>Real customers, real data. Only tests allowed there will run.</p>
        <label className="field">
          <span>
            Type <strong>{stage}</strong> to continue
          </span>
          <input
            ref={input}
            value={typed}
            aria-label={`Type ${stage} to confirm`}
            onChange={(event) => setTyped(event.target.value)}
            onKeyDown={(event) => event.key === 'Escape' && onCancel()}
          />
        </label>
        <div className="actions">
          <button type="button" className="ghost" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="primary danger" disabled={typed.trim() !== stage}>
            Start on {stage}
          </button>
        </div>
      </form>
    </div>
  );
}
