import { useEffect, useRef, useState } from 'react';

import { ago, syncApi, type SyncStatus } from '../api';
import { openFile } from '../files';
import { syncLabel, useSync } from '../sync';

async function copyReport(): Promise<string> {
  const { report } = await syncApi.report();
  try {
    await navigator.clipboard.writeText(report);
    return 'Report copied – paste it into a message to a developer.';
  } catch {
    return report;
  }
}

/** The sync state in the header; a click shows details, "Sync now" and "Share for review". */
export function SyncBadge() {
  const status = useSync();
  const [open, setOpen] = useState(false);
  const asking = status?.decided === false && !status.enabled;
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string>();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onClick = (event: MouseEvent) => {
      if (box.current && !box.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, [open]);

  if (!status) {
    return null;
  }
  const shown = open || asking;
  const act = async (action: 'sync' | 'enable' | 'disable') => {
    setBusy(true);
    setNote(undefined);
    try {
      await syncApi.act(action);
    } catch (error) {
      setNote((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="sync" ref={box}>
      <button
        type="button"
        className={`sync-badge ${status.state}`}
        aria-expanded={shown}
        aria-label={`Sync: ${syncLabel(status)}`}
        onClick={() => setOpen(!open)}
      >
        <span className="sync-dot" aria-hidden="true" />
        {syncLabel(status)}
      </button>
      {shown ? (
        <div className="sync-popover" role="dialog" aria-label="Sync">
          <SyncDetails status={status} />
          <div className="actions start">
            {status.enabled ? (
              <>
                <button
                  type="button"
                  className="primary"
                  disabled={busy || status.state === 'syncing'}
                  onClick={() => void act('sync')}
                >
                  Sync now
                </button>
                {status.prUrl ? (
                  <a className="ghost" href={status.prUrl} target="_blank" rel="noreferrer noopener">
                    Share for review
                  </a>
                ) : null}
              </>
            ) : asking ? (
              <>
                <button type="button" className="primary" disabled={busy} onClick={() => void act('enable')}>
                  No – keep my work synced
                </button>
                <button type="button" className="ghost" disabled={busy} onClick={() => void act('disable')}>
                  Yes, I use Git myself
                </button>
              </>
            ) : (
              <button type="button" className="primary" disabled={busy} onClick={() => void act('enable')}>
                Keep my work synced
              </button>
            )}
            {status.state === 'paused' || status.state === 'error' ? (
              <button type="button" className="ghost" onClick={() => void copyReport().then(setNote)}>
                Copy report for a developer
              </button>
            ) : null}
          </div>
          {note ? <p className="muted small sync-note">{note}</p> : null}
          {status.enabled ? (
            <button type="button" className="link small" disabled={busy} onClick={() => void act('disable')}>
              Turn sync off (I use Git myself)
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function SyncDetails({ status }: { status: SyncStatus }) {
  if (!status.enabled && !status.decided) {
    return (
      <>
        <p>
          <strong>Do you use Git yourself?</strong>
        </p>
        <p>
          If not, Studio does it for you: it keeps your copy of COVA up to date, saves your work on a ticket
          to its own branch and uploads it to Bitbucket – without Git commands.
        </p>
      </>
    );
  }
  if (!status.enabled) {
    return (
      <p>
        Studio can keep your copy up to date and your work safe on Bitbucket: it saves your changes in{' '}
        <code>projects/</code> to a branch per ticket, brings in the changes of your colleagues and uploads
        everything – without Git commands.
      </p>
    );
  }
  return (
    <>
      {status.message ? (
        <p className={status.state === 'synced' ? '' : 'warning-line'}>{status.message}</p>
      ) : null}
      <dl className="facts">
        {status.branch ? (
          <div className="fact">
            <dt>{status.ticket ? 'Ticket branch' : 'Your branch'}</dt>
            <dd className="mono">{status.branch}</dd>
          </div>
        ) : null}
        {status.lastSync ? (
          <div className="fact">
            <dt>Last synced</dt>
            <dd>{ago(status.lastSync)}</dd>
          </div>
        ) : null}
        <div className="fact">
          <dt>Ready to share</dt>
          <dd>
            {status.ahead
              ? `${status.ahead} changed ${status.ahead === 1 ? 'file' : 'files'} not yet in ${status.base}`
              : `Nothing – ${status.base} has all your work`}
          </dd>
        </div>
      </dl>
      {status.conflicts.length ? (
        <>
          <p className="small">Changed by you and a colleague:</p>
          <ul className="plain mono small">
            {status.conflicts.map((file) => (
              <li key={file}>{file}</li>
            ))}
          </ul>
        </>
      ) : null}
      {status.outside.length ? (
        <p className="muted small">
          {status.outside.length} changed {status.outside.length === 1 ? 'file' : 'files'} outside projects/ –
          sync leaves {status.outside.length === 1 ? 'it' : 'them'} to a developer.
        </p>
      ) : null}
      {status.prUrl ? (
        <p className="muted small">
          “Share for review” opens Bitbucket with a pull request of your branch into {status.base} – click
          Create there.
        </p>
      ) : null}
    </>
  );
}

/** A band under the header when sync needs a person: paused by a conflict, or failing. */
export function SyncBanner() {
  const status = useSync();
  const [note, setNote] = useState<string>();
  if (!status?.enabled || (status.state !== 'paused' && status.state !== 'error')) {
    return null;
  }
  return (
    <div className="sync-banner" role="alert">
      <strong>{status.state === 'paused' ? 'Sync paused.' : 'Sync problem.'}</strong> {status.message}
      {status.conflicts[0] ? (
        <button type="button" className="file-link" onClick={() => openFile(status.conflicts[0]!)}>
          {status.conflicts[0]}
        </button>
      ) : null}
      <button type="button" className="ghost" onClick={() => void copyReport().then(setNote)}>
        Copy report for a developer
      </button>
      {note ? <span className="small">{note}</span> : null}
    </div>
  );
}
