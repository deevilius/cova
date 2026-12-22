import { useEffect, useState } from 'react';

import { api, type ConnectionsInfo, type FixVersion, type MyTicketsInfo } from './api';

export interface MyTicketsState {
  jira: 'unknown' | 'configured' | 'missing';
  /** The open fix versions to filter by. */
  versions: FixVersion[];
  fixVersion: string;
  setFixVersion(version: string): void;
  info: MyTicketsInfo | undefined;
  error: string | undefined;
  loading: boolean;
}

/** The tester's open Jira tickets, filtered by fix version – for the table and the "Next ticket" tile of Home. */
export function useMyTickets(): MyTicketsState {
  const [jira, setJira] = useState<MyTicketsState['jira']>('unknown');
  const [versions, setVersions] = useState<FixVersion[]>([]);
  const [fixVersion, setFixVersion] = useState('');
  const [info, setInfo] = useState<MyTicketsInfo>();
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api.connections().then(
      (connections: ConnectionsInfo) => {
        const state = connections.services.find((service) => service.service === 'jira');
        setJira(state?.configured ? 'configured' : 'missing');
      },
      () => setJira('configured'), // let the ticket call say what is wrong
    );
  }, []);

  useEffect(() => {
    if (jira !== 'configured') {
      return;
    }
    api.fixVersions().then(
      (result) => setVersions(result.versions.filter((version) => !version.released)),
      () => setVersions([]), // no default Jira project: no filter
    );
  }, [jira]);

  useEffect(() => {
    if (jira !== 'configured') {
      return;
    }
    let current = true;
    setLoading(true);
    setError(undefined);
    api
      .myTickets(fixVersion || undefined)
      .then(
        (result) => current && setInfo(result),
        (failure: Error) => current && setError(failure.message),
      )
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [jira, fixVersion]);

  return { jira, versions, fixVersion, setFixVersion, info, error, loading };
}
