import { useEffect, useState } from 'react';

import { api, type ConnectionsInfo, type DoctorReport, plural } from './api';
import { useSession } from './session';
import { useSync } from './sync';

/** One of the first steps; `done` is undefined while its state is being read. */
export interface FirstStep {
  id: 'sync' | 'setup' | 'connections';
  done: boolean | undefined;
  /** Its real state in a few words, e.g. "2 of 4 configured". */
  state: string;
}

type Loaded<T> = { value?: T; error?: string };

/** The setup checks take a few seconds – run them once per project and stage while Studio is open. */
const doctorRuns = new Map<string, Promise<DoctorReport>>();

function setupReport(project: string, stage: string | undefined): Promise<DoctorReport> {
  const key = `${project}\u0000${stage ?? ''}`;
  let run = doctorRuns.get(key);
  if (!run) {
    run = api.doctor(project, stage, true);
    doctorRuns.set(key, run);
    run.catch(() => doctorRuns.delete(key));
  }
  return run;
}

/** Forgets the cached setup checks – after the user checked again, and for tests. */
export function forgetSetupChecks(): void {
  doctorRuns.clear();
}

function useLoaded<T>(load: (() => Promise<T>) | undefined, deps: unknown[]): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({});
  useEffect(() => {
    if (!load) {
      return;
    }
    let live = true;
    setState({});
    load().then(
      (value) => live && setState({ value }),
      (failure: Error) => live && setState({ error: failure.message }),
    );
    return () => {
      live = false;
    };
  }, deps);
  return state;
}

/** The first steps with Studio – keep my work, check the setup, connect the services – and which are done. */
export function useFirstSteps(): FirstStep[] {
  const { project, stage } = useSession();
  const sync = useSync();
  const setup = useLoaded(project ? () => setupReport(project, stage?.name) : undefined, [
    project,
    stage?.name,
  ]);
  const connections = useLoaded<ConnectionsInfo>(() => api.connections(), []);

  return [
    {
      id: 'sync',
      done: sync ? sync.enabled || sync.decided : undefined,
      state: !sync
        ? 'reading…'
        : sync.enabled
          ? 'sync is on'
          : sync.decided
            ? 'you use Git yourself'
            : 'open',
    },
    { id: 'setup', ...setupState(setup) },
    { id: 'connections', ...connectionsState(connections) },
  ];
}

function setupState({ value, error }: Loaded<DoctorReport>): Omit<FirstStep, 'id'> {
  if (error) {
    return { done: false, state: `could not check: ${error}` };
  }
  if (!value) {
    return { done: undefined, state: 'checking…' };
  }
  if (value.problems) {
    return { done: false, state: plural(value.problems, 'problem') };
  }
  return {
    done: true,
    state: value.warnings ? `no problems, ${plural(value.warnings, 'warning')}` : 'all checks passed',
  };
}

function connectionsState({ value, error }: Loaded<ConnectionsInfo>): Omit<FirstStep, 'id'> {
  if (error) {
    return { done: false, state: `could not read: ${error}` };
  }
  if (!value) {
    return { done: undefined, state: 'reading…' };
  }
  const configured = value.services.filter((service) => service.configured).length;
  return {
    done: value.services.length > 0 && configured === value.services.length,
    state: `${configured} of ${value.services.length} configured`,
  };
}
