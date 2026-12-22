import { createContext, type ReactNode, useContext, useEffect, useState } from 'react';

import { syncApi, type SyncStatus } from './api';
import { useServerEvent, useStreamStart } from './events';
import { useSession } from './session';

const SyncContext = createContext<SyncStatus | undefined>(undefined);

/** Where the sync of the tester's work stands – live from `sync` events, for the header and the chat summary. */
export function SyncProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SyncStatus>();
  // the practice mode writes into a copy that belongs to no Git branch
  const { practice } = useSession().info;
  useServerEvent<SyncStatus>('sync', setStatus);
  useStreamStart(() => void (practice || syncApi.status().then(setStatus, () => {})));
  useEffect(() => {
    if (practice) {
      return;
    }
    let open = true;
    syncApi.status().then(
      (loaded) => open && setStatus((current) => current ?? loaded),
      () => {},
    );
    return () => {
      open = false;
    };
  }, [practice]);
  return <SyncContext.Provider value={status}>{children}</SyncContext.Provider>;
}

export function useSync(): SyncStatus | undefined {
  return useContext(SyncContext);
}

/** One short line for the badge, e.g. "Synced", "Not synced yet". */
export function syncLabel(status: SyncStatus): string {
  switch (status.state) {
    case 'off':
      return 'Sync off';
    case 'synced':
      return 'Synced';
    case 'pending':
      return 'Not synced yet';
    case 'syncing':
      return 'Syncing…';
    case 'paused':
      return 'Sync paused';
    case 'offline':
      return 'Offline';
    case 'error':
      return 'Sync problem';
  }
}
