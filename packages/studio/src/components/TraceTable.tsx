import type { TraceRow } from '../api';

const pageId = (link: string) => /pageId=(\d+)/.exec(link)?.[1] ?? link;

/**
 * The traceability matrix: requirement (Confluence page of the capability) → Jira ticket → library case → spec →
 * last local result → last Octane run → open defects.
 */
export function TraceTable({ rows }: { rows: TraceRow[] }) {
  if (rows.length === 0) {
    return <p className="muted">No test case.</p>;
  }
  return (
    <div className="table-scroll">
      <table className="table trace" aria-label="Traceability">
        <thead>
          <tr>
            <th>Requirement</th>
            <th>Tickets</th>
            <th>Test case</th>
            <th>Automated by</th>
            <th>Local</th>
            <th>Octane</th>
            <th>Defects</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>
                <div>{row.capability}</div>
                {row.requirements.map((link) =>
                  /^https?:/.test(link) ? (
                    <a key={link} className="link" href={link} target="_blank" rel="noreferrer">
                      page {pageId(link)}
                    </a>
                  ) : (
                    <span key={link} className="muted">
                      page {link}{' '}
                    </span>
                  ),
                )}
              </td>
              <td>{row.tickets.join(', ') || <span className="muted">–</span>}</td>
              <td>
                <span className="mono">{row.id}</span> {row.title}
                <div className="muted">
                  {row.project} · {row.kind} · {row.status}
                </div>
              </td>
              <td className="mono small">
                {row.specs.length ? (
                  row.specs.map((spec) => <div key={spec}>{spec.split('#')[0]}</div>)
                ) : (
                  <span className="muted">–</span>
                )}
              </td>
              <td>
                {row.local ? (
                  <span className={row.local.status}>
                    {row.local.status} <span className="muted">({row.local.stage})</span>
                  </span>
                ) : (
                  <span className="muted">–</span>
                )}
              </td>
              <td>
                {row.octane ? (
                  <>
                    <span className="mono">{row.octane}</span>
                    {row.drift ? <span className="badge warn">changed</span> : null}
                    <div
                      className={row.octaneRun && /passed/i.test(row.octaneRun.status) ? 'passed' : 'muted'}
                    >
                      {row.octaneRun?.status ?? 'no run'}
                    </div>
                  </>
                ) : (
                  <span className="failed">not in Octane</span>
                )}
              </td>
              <td>
                {row.defects.length ? (
                  row.defects.map((defect) => (
                    <a
                      key={defect.id}
                      className={`link ${defect.blocking ? 'failed' : ''}`}
                      href={defect.url}
                      target="_blank"
                      rel="noreferrer"
                      title={`${defect.name} – ${defect.severity ?? ''} ${defect.phase}`}
                    >
                      {defect.id}{' '}
                    </a>
                  ))
                ) : (
                  <span className="muted">–</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
