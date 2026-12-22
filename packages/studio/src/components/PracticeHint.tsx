import { navigate } from '../routes';

/** The ticket whose way from the requirement to the test is recorded (server: `practice/data.ts`). */
const GUIDED_TICKET = 'SHOP-101';

/** Home in the practice mode: what is invented here, and where to start. */
export function PracticeHint() {
  return (
    <section className="panel practice-hint" aria-labelledby="practice-hint">
      <h2 id="practice-hint">Practice mode</h2>
      <p>
        The tickets, requirement pages, builds and results are invented; Jira, Confluence, Octane and Jenkins
        are simulated and the agents answer from a recording. Try everything: nothing real is touched, and the
        next start begins again.
      </p>
      <p>
        <button type="button" className="primary" onClick={() => navigate(`/tickets/${GUIDED_TICKET}`)}>
          Start with {GUIDED_TICKET}
        </button>{' '}
        <button type="button" className="ghost" onClick={() => navigate('/docs/guide/practice')}>
          What you can practise
        </button>
      </p>
    </section>
  );
}
