import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';

import { api, ApiError, type SessionInfo, type StageInfo } from './api';

/** Project and stage the whole app works in – like the session of the terminal app. */
export interface Session {
  info: SessionInfo;
  project: string | undefined;
  /** What people read for the project: its `cova.title`, else its folder name. */
  title: string | undefined;
  stage: StageInfo | undefined;
  stages: StageInfo[];
  selectProject(name: string): void;
  selectStage(name: string): void;
}

export type SessionState =
  | { status: 'loading' }
  | { status: 'signed-out'; message: string }
  | { status: 'error'; message: string }
  | { status: 'ready'; session: Session };

const SessionContext = createContext<Session | undefined>(undefined);

const STORAGE_KEY = 'cova-studio:selection';

function remembered(): { project?: string; stage?: string } {
  try {
    return JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}') as {
      project?: string;
      stage?: string;
    };
  } catch {
    return {};
  }
}

/** Loads the session from the local server and keeps the chosen project and stage (also across reloads). */
export function useSessionState(): SessionState {
  const [info, setInfo] = useState<SessionInfo>();
  const [failure, setFailure] = useState<SessionState>();
  const [project, setProject] = useState<string>();
  const [stages, setStages] = useState<StageInfo[]>([]);
  const [stageName, setStageName] = useState<string>();

  useEffect(() => {
    api.session().then(
      (loaded) => {
        const saved = remembered();
        const names = loaded.projects.map((p) => p.name);
        const preferred = [saved.project, loaded.last.project, names[0]].find((n) => n && names.includes(n));
        setInfo(loaded);
        setProject(preferred);
        setStageName(saved.project === preferred ? saved.stage : loaded.last.stage);
      },
      (error: unknown) =>
        setFailure(
          error instanceof ApiError && error.status === 401
            ? { status: 'signed-out', message: error.message }
            : { status: 'error', message: (error as Error).message },
        ),
    );
  }, []);

  useEffect(() => {
    if (!project) {
      return;
    }
    let current = true;
    api.stages(project).then(
      (loaded) => current && setStages(loaded),
      () => current && setStages([]),
    );
    return () => {
      current = false;
    };
  }, [project]);

  const stage = stages.find((s) => s.name === stageName) ?? stages.find((s) => s.default) ?? stages[0];

  useEffect(() => {
    if (project) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ project, stage: stage?.name }));
    }
  }, [project, stage?.name]);

  const selectProject = useCallback((name: string) => {
    setProject(name);
    setStages([]);
    setStageName(undefined);
  }, []);

  return useMemo((): SessionState => {
    if (failure) {
      return failure;
    }
    if (!info) {
      return { status: 'loading' };
    }
    const title = info.projects.find((p) => p.name === project)?.title ?? project;
    return {
      status: 'ready',
      session: { info, project, title, stage, stages, selectProject, selectStage: setStageName },
    };
  }, [failure, info, project, stage, stages, selectProject]);
}

export function SessionProvider({ session, children }: { session: Session; children: ReactNode }) {
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>;
}

/** The session of the app; only inside {@link SessionProvider}. */
export function useSession(): Session {
  const session = useContext(SessionContext);
  if (!session) {
    throw new Error('useSession outside of SessionProvider');
  }
  return session;
}
