import { useState } from 'react';

import { api, plural, type TicketDetail } from '../../api';
import { navigate } from '../../routes';
import { useSelection } from './hooks';

/** A case can go to Octane when it is reviewed, or published and changed since. */
const publishable = (testCase: TicketDetail['cases'][number]) =>
  testCase.usesOctane &&
  (testCase.status === 'reviewed' || (testCase.status === 'published' && testCase.drift));

/** The step after Design: the reviewed cases go to Octane. */
export function Publish({
  detail,
  number,
  reload,
}: {
  detail: TicketDetail;
  number: number;
  reload: () => void;
}) {
  const candidates = detail.cases.filter(publishable);
  const { chosen, toggle, clear } = useSelection();
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const publish = async () => {
    setBusy(true);
    const lines: string[] = [];
    for (const testCase of candidates.filter((candidate) => chosen.has(candidate.id))) {
      try {
        const result = await api.publishCase(testCase.project, testCase.id);
        lines.push(
          result.replaced
            ? `${testCase.id}: created in Octane as automated test ${result.id}; its former test ${result.replaced} stays there with its runs`
            : `${testCase.id}: ${result.created ? 'created' : 'updated'} in Octane`,
        );
      } catch (failure) {
        lines.push(`${testCase.id}: ${(failure as Error).message}`);
      }
      setLog([...lines]);
    }
    setBusy(false);
    clear();
    reload();
  };

  const inOctane = detail.cases.filter((testCase) => testCase.usesOctane && testCase.octane);

  return (
    <section className="panel" aria-labelledby="step-publish">
      <h2 id="step-publish">{number} Publish to Octane</h2>
      <p className="muted">
        Pick the cases that go to Octane – the official record, where they are reviewed and run. Only reviewed
        cases, or published ones that changed since, can go.
      </p>
      {candidates.length === 0 ? (
        <p className="muted">Nothing to publish.</p>
      ) : (
        <>
          <ul className="plain" aria-label="Cases to publish">
            {candidates.map((testCase) => (
              <li key={testCase.id}>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={chosen.has(testCase.id)}
                    onChange={() => toggle(testCase.id)}
                  />
                  {testCase.id} {testCase.title}
                  {testCase.drift ? <span className="badge warn">changed since publish</span> : null}
                </label>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="primary"
            disabled={busy || chosen.size === 0 || !detail.octaneLink}
            onClick={() => void publish()}
          >
            {busy
              ? 'Publishing…'
              : chosen.size === 0
                ? 'Choose the cases to publish'
                : `Publish ${plural(chosen.size, 'case')} to Octane`}
          </button>
          {!detail.octaneLink ? (
            <p className="muted">
              Octane is not set up –{' '}
              <button type="button" className="link" onClick={() => navigate('/connections?service=octane')}>
                connect it
              </button>
              .
            </p>
          ) : null}
        </>
      )}
      {log.length ? (
        <ul className="plain" aria-label="Publish result">
          {log.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
      {inOctane.length && detail.octaneLink ? (
        <p>
          In Octane:{' '}
          {inOctane.map((testCase) => (
            <a
              key={testCase.id}
              className="octane-link"
              href={detail.octaneLink!.replace('{id}', testCase.octane!)}
              target="_blank"
              rel="noopener noreferrer"
            >
              {testCase.id}
            </a>
          ))}
        </p>
      ) : null}
    </section>
  );
}
