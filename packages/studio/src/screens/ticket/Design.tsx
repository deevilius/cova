import { useState } from 'react';

import { useAction } from '../../action';
import { api, plural, type TicketDetail } from '../../api';
import { bodyOf } from '../../cases';
import { navigate } from '../../routes';
import { useSession } from '../../session';
import { useStartChat } from './hooks';
import { designSource } from './prompts';

type Style = 'manual' | 'gherkin';
type Case = TicketDetail['cases'][number];

function useStyle(key: string): [Style, (style: Style) => void] {
  const storage = `cova-studio:ticket-style:${key}`;
  const [style, setStyle] = useState<Style>(() =>
    window.localStorage.getItem(storage) === 'gherkin' ? 'gherkin' : 'manual',
  );
  return [
    style,
    (next) => {
      window.localStorage.setItem(storage, next);
      setStyle(next);
    },
  ];
}

/** Step 2: the planner drafts the cases of the ticket, the tester marks them reviewed. */
export function Design({ detail, reload }: { detail: TicketDetail; reload: () => void }) {
  const { project, title } = useSession();
  const { ticket } = detail;
  const [style, setStyle] = useStyle(ticket.key);
  const chat = useStartChat();
  const { error, run } = useAction();

  const review = (testCase: Case) =>
    run(async () => {
      await api.saveCase(testCase.project, { ...bodyOf(testCase), status: 'reviewed' });
      reload();
    });

  return (
    <section className="panel" aria-labelledby="step-design">
      <h2 id="step-design">2 Design test cases</h2>
      <div className="toolbar">
        <div className="tabs" role="radiogroup" aria-label="Kind of test cases">
          {(['manual', 'gherkin'] as const).map((option) => (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={style === option}
              className={style === option ? 'active' : undefined}
              onClick={() => setStyle(option)}
            >
              {option === 'manual' ? 'Manual steps' : 'Manual steps + Gherkin'}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="primary"
          disabled={chat.busy || !project}
          onClick={() =>
            void chat.start({
              agent: 'plan',
              project,
              input: designSource(detail),
              libraryCases: true,
              ...(style === 'gherkin' ? { gherkin: true } : {}),
              ticket: ticket.key,
            })
          }
        >
          {chat.busy ? 'Starting…' : 'Generate test cases with AI'}
        </button>
      </div>
      <p className="muted">
        Drafts go into the regression library of <strong>{title}</strong>, each naming {ticket.key}. Review
        them, then mark them reviewed.
      </p>
      {chat.error ? <p className="error">{chat.error}</p> : null}
      {error ? <p className="error">{error}</p> : null}
      {detail.cases.length === 0 ? (
        <p className="muted">No case names {ticket.key} yet.</p>
      ) : (
        <table className="table" aria-label="Test cases of the ticket">
          <thead>
            <tr>
              <th>Case</th>
              <th>Capability</th>
              <th>Kind</th>
              <th>Status</th>
              <th>Automated by</th>
            </tr>
          </thead>
          <tbody>
            {detail.cases.map((testCase) => (
              <tr key={testCase.id}>
                <td>
                  <a
                    href={`/files?path=projects/${testCase.project}/${testCase.file}`}
                    onClick={(event) => {
                      event.preventDefault();
                      navigate(
                        `/files?path=${encodeURIComponent(`projects/${testCase.project}/${testCase.file}`)}`,
                      );
                    }}
                  >
                    {testCase.id}
                  </a>{' '}
                  {testCase.title}
                </td>
                <td>{testCase.capability}</td>
                <td>{testCase.kind}</td>
                <td>
                  <span className={`badge status-${testCase.status}`}>{testCase.status}</span>
                  {testCase.status === 'draft' ? (
                    <button type="button" className="link" onClick={() => void review(testCase)}>
                      Mark reviewed
                    </button>
                  ) : null}
                </td>
                <td>{testCase.specs.length ? plural(testCase.specs.length, 'spec') : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
