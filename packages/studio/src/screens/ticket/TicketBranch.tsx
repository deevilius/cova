import { useAction } from '../../action';
import { syncApi } from '../../api';
import { useSync } from '../../sync';

/**
 * Where the work on this ticket goes in Git – for testers whose work Studio syncs: one branch `ticket/<KEY>` per
 * ticket (decision 0008). Nothing for developers, who keep their own Git.
 */
export function TicketBranch({ ticketKey }: { ticketKey: string }) {
  const status = useSync();
  const { busy, error, run } = useAction();
  if (!status?.enabled) {
    return null;
  }
  if (status.ticket === ticketKey) {
    return (
      <p className="ticket-branch muted small">
        Your work on this ticket is synced to the branch <code>{status.branch}</code>.
        {status.prUrl ? (
          <>
            {' '}
            <a href={status.prUrl} target="_blank" rel="noreferrer noopener">
              Share for review
            </a>{' '}
            when it is ready.
          </>
        ) : null}
      </p>
    );
  }
  return (
    <div className="ticket-branch">
      <p className="muted small">
        {status.ticket
          ? `You are working on ${status.ticket}. Switching saves that work first.`
          : 'Keep the work on this ticket on its own branch – reviewed and merged on its own.'}
      </p>
      <button
        type="button"
        className="ghost"
        disabled={busy || status.state === 'syncing'}
        onClick={() => void run(() => syncApi.ticket(ticketKey))}
      >
        {busy ? 'Switching…' : `Work on ${ticketKey}`}
      </button>
      {error ? <p className="error small">{error}</p> : null}
    </div>
  );
}
