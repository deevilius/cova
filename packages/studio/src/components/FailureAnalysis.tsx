import { useState } from 'react';

import type { FailedTest, FailureKind } from '../api';

const KINDS: Record<FailureKind, [label: string, badge: string, next: string]> = {
  product: [
    'Product',
    'danger',
    'Repeat the steps by hand. If it is a bug, create the ticket from the draft.',
  ],
  test: ['Test', 'warn', 'Debug the test, or let the agent “Fix tests” repair it.'],
  environment: ['Environment', 'subtle', 'Check the stage, then re-run the failed tests.'],
  unclear: ['Unclear', 'subtle', 'Read the whole error, or look at the trace.'],
};

export function VerdictBadge({ kind }: { kind: FailureKind }) {
  const [label, badge] = KINDS[kind];
  return <span className={`badge ${badge}`}>{label}</span>;
}

/** Why a test probably failed and what to do about it, with the draft of a Jira ticket. */
export function FailureAnalysis({ test }: { test: FailedTest }) {
  const [note, setNote] = useState<string>();
  const { verdict, draft } = test;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setNote(`${what} copied.`);
    } catch {
      setNote('The browser does not allow copying – select the text and copy it yourself.');
    }
  };
  return (
    <div className="failure-analysis">
      <p>
        <strong>Probably: {KINDS[verdict.kind][0].toLowerCase()}.</strong> {verdict.reason}{' '}
        <span className="muted">{KINDS[verdict.kind][2]}</span>
      </p>
      {draft ? (
        <details>
          <summary>Draft of a Jira ticket</summary>
          <p className="muted">COVA creates nothing in Jira: copy the text into a new ticket and check it.</p>
          <div className="mono">{draft.summary}</div>
          <pre className="draft">{draft.description}</pre>
          <div className="actions start">
            <button type="button" className="mini" onClick={() => void copy(draft.summary, 'Title')}>
              Copy title
            </button>
            <button
              type="button"
              className="mini"
              onClick={() => void copy(draft.description, 'Description')}
            >
              Copy description
            </button>
            {note ? <span role="status">{note}</span> : null}
          </div>
        </details>
      ) : null}
    </div>
  );
}
