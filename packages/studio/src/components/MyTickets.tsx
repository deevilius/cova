import { useEffect, useState } from 'react';

import { api, type ConnectionsInfo, type FixVersion, type MyTicketsInfo, nextStep, plural } from '../api';
import { navigate } from '../routes';

/** The tester's Jira tickets – assigned or as test lead – with their FA and how far they are along the lifecycle. */
export function MyTickets() {
  const [jira, setJira] = useState<'unknown' | 'configured' | 'missing'>('unknown');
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

  return (
    <section className="panel my-tickets" aria-labelledby="my-tickets">
      <div className="title-row">
        <h2 id="my-tickets">My tickets</h2>
        {versions.length > 0 ? (
          <select
            aria-label="Fix version"
            value={fixVersion}
            onChange={(event) => setFixVersion(event.target.value)}
          >
            <option value="">All open fix versions</option>
            {versions.map((version) => (
              <option key={version.id} value={version.name}>
                {version.name}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {jira === 'missing' ? (
        <p className="muted">
          Connect Jira to see the tickets assigned to you or with you as test lead.{' '}
          <button type="button" className="link" onClick={() => navigate('/connections')}>
            Set up Jira →
          </button>
        </p>
      ) : null}
      {error ? <p className="error">{error}</p> : null}
      {loading && !info ? <p className="muted">Asking Jira…</p> : null}
      {info?.warning ? <p className="muted">{info.warning}</p> : null}
      {info && info.tickets.length === 0 ? (
        <p className="muted">
          No open ticket assigned to you or with you in “{info.field}”
          {info.fixVersion ? ` in ${info.fixVersion}` : ''}.
        </p>
      ) : null}
      {info && info.tickets.length > 0 ? (
        <table className="table tickets" aria-label="My tickets">
          <thead>
            <tr>
              <th>Ticket</th>
              <th>Status</th>
              <th>Business requirement</th>
              <th>Test cases</th>
              <th>Next step</th>
            </tr>
          </thead>
          <tbody>
            {info.tickets.map((ticket) => (
              <tr key={ticket.key}>
                <td>
                  <a
                    href={`/tickets/${ticket.key}`}
                    onClick={(event) => {
                      event.preventDefault();
                      navigate(`/tickets/${ticket.key}`);
                    }}
                  >
                    {ticket.key}
                  </a>{' '}
                  {ticket.summary}
                  {ticket.type ? <span className="muted"> · {ticket.type}</span> : null}
                </td>
                <td>{ticket.status}</td>
                <td>
                  {ticket.requirements.length > 0 ? (
                    ticket.requirements.map((page) => (
                      <a key={page.url} href={page.url} target="_blank" rel="noopener noreferrer">
                        {page.title}
                      </a>
                    ))
                  ) : (
                    <span className="muted">{ticket.epic ? `none linked in ${ticket.epic}` : 'none'}</span>
                  )}
                </td>
                <td>
                  {ticket.progress.cases === 0 ? (
                    <span className="muted">none yet</span>
                  ) : (
                    [
                      plural(ticket.progress.cases, 'case'),
                      ...(ticket.progress.forOctane ? [`${ticket.progress.inOctane} in Octane`] : []),
                      `${ticket.progress.automated} automated`,
                    ].join(' · ')
                  )}
                </td>
                <td>
                  <span className="badge subtle">{nextStep(ticket.progress)}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </section>
  );
}
