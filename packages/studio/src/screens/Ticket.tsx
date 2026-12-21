import { useEffect, useState } from 'react';

import { api, type LibraryCase, nextStep, plural, syncApi, type TicketDetail } from '../api';
import { navigate } from '../routes';
import { useSession } from '../session';
import { useSync } from '../sync';
import { useTasks } from '../task';
import { bodyOf } from './Library';

type Style = 'manual' | 'gherkin';
type Case = LibraryCase & { project: string };

/** Longest Jira description that goes into the prompt; the agent can ask for the rest. */
const DESCRIPTION_LIMIT = 12_000;

const steps = ['Analyze', 'Design', 'Publish', 'Automate', 'Verify'] as const;

/** The key of /tickets/<key>, or undefined on /tickets. */
export function ticketKey(path: string): string | undefined {
  const key = decodeURIComponent(path.replace(/^\/tickets\/?/, '')).trim();
  return key || undefined;
}

/** What the planner gets to write the cases of a ticket from: the ticket, its FA and its description. */
export function designSource(detail: TicketDetail): string {
  const { ticket } = detail;
  const description = detail.description.trim();
  return [
    `Jira ticket ${ticket.key}: ${ticket.summary} (${ticket.url})`,
    ...detail.ticket.requirements.map((page) => `Business requirement (Confluence): ${page.url}`),
    ...(description
      ? [
          '',
          'Description of the ticket (Jira markup):',
          description.length > DESCRIPTION_LIMIT
            ? `${description.slice(0, DESCRIPTION_LIMIT)}\n[…cut]`
            : description,
        ]
      : []),
  ].join('\n');
}

/** A case can go to Octane when it is reviewed, or published and changed since. */
const publishable = (testCase: Case) =>
  testCase.status === 'reviewed' || (testCase.status === 'published' && testCase.drift);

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

/** One ticket along the quality lifecycle: analyze its requirement, design its cases, publish them to Octane. */
export function Ticket({ path }: { path: string }) {
  const key = ticketKey(path);
  const [detail, setDetail] = useState<TicketDetail>();
  const [error, setError] = useState<string>();
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!key) {
      return;
    }
    let current = true;
    setError(undefined);
    api.ticket(key).then(
      (result) => current && setDetail(result),
      (failure: Error) => current && setError(failure.message),
    );
    return () => {
      current = false;
    };
  }, [key, version]);

  if (!key) {
    return (
      <div className="screen">
        <h1>Ticket</h1>
        <p className="muted">
          Open a ticket from{' '}
          <button type="button" className="link" onClick={() => navigate('/')}>
            My tickets
          </button>
          .
        </p>
      </div>
    );
  }
  if (error) {
    return (
      <div className="screen">
        <h1>{key}</h1>
        <p className="error">{error}</p>
      </div>
    );
  }
  if (!detail || detail.ticket.key !== key) {
    return (
      <div className="screen">
        <h1>{key}</h1>
        <p className="muted">Asking Jira…</p>
      </div>
    );
  }
  return <Workspace detail={detail} reload={() => setVersion((value) => value + 1)} />;
}

function Workspace({ detail, reload }: { detail: TicketDetail; reload: () => void }) {
  const { ticket } = detail;
  const next = nextStep(ticket.progress);
  const done = (step: (typeof steps)[number]) =>
    step === 'Design'
      ? ticket.progress.cases > 0
      : step === 'Publish'
        ? ticket.progress.cases > 0 && ticket.progress.inOctane === ticket.progress.cases
        : step === 'Automate'
          ? ticket.progress.automated > 0
          : false;

  return (
    <div className="screen ticket">
      <h1>
        {ticket.key} <span className="ticket-summary">{ticket.summary}</span>
      </h1>
      <p className="lead">
        {ticket.status}
        {ticket.type ? ` · ${ticket.type}` : ''}
        {ticket.fixVersions.length ? ` · ${ticket.fixVersions.join(', ')}` : ''} ·{' '}
        <a href={ticket.url} target="_blank" rel="noopener noreferrer">
          Open in Jira
        </a>
      </p>
      {detail.warning ? <p className="muted">{detail.warning}</p> : null}
      <TicketBranch ticketKey={ticket.key} />

      <ol className="lifecycle" aria-label="Lifecycle">
        {steps.map((step, index) => (
          <li
            key={step}
            className={`${done(step) ? 'done' : ''}${step === next ? ' current' : ''}`}
            aria-current={step === next ? 'step' : undefined}
          >
            <span className="lifecycle-number">{done(step) ? '✓' : index + 1}</span> {step}
          </li>
        ))}
      </ol>

      <Analyze detail={detail} />
      <Design detail={detail} reload={reload} />
      <Publish detail={detail} reload={reload} />

      <Automate detail={detail} />
      <Verify detail={detail} />
    </div>
  );
}

/**
 * Where the work on this ticket goes in Git – for testers whose work Studio syncs: one branch `ticket/<KEY>` per
 * ticket (decision 0008). Nothing for developers, who keep their own Git.
 */
export function TicketBranch({ ticketKey }: { ticketKey: string }) {
  const status = useSync();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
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
  const start = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await syncApi.ticket(ticketKey);
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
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
        onClick={() => void start()}
      >
        {busy ? 'Switching…' : `Work on ${ticketKey}`}
      </button>
      {error ? <p className="error small">{error}</p> : null}
    </div>
  );
}

function useStart() {
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const start = async (body: Parameters<typeof api.startChat>[0]) => {
    setBusy(true);
    setError(undefined);
    try {
      await api.startChat(body);
      navigate('/ai');
    } catch (failure) {
      setError((failure as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return { error, busy, start };
}

function Analyze({ detail }: { detail: TicketDetail }) {
  const { ticket } = detail;
  const chat = useStart();
  return (
    <section className="panel" aria-labelledby="step-analyze">
      <h2 id="step-analyze">1 Analyze the requirement</h2>
      {ticket.requirements.length > 0 ? (
        <>
          <p className="muted">
            The business requirement (FA) of {ticket.epic}. The analyst checks it against the criteria catalog
            and drafts one comment with questions to the author – it is posted in Confluence only after your
            OK.
          </p>
          <ul className="plain">
            {ticket.requirements.map((page) => (
              <li key={page.url}>
                <a href={page.url} target="_blank" rel="noopener noreferrer">
                  {page.title}
                </a>{' '}
                <button
                  type="button"
                  className="ghost"
                  disabled={chat.busy}
                  onClick={() => void chat.start({ agent: 'check', input: page.url })}
                >
                  Check with the analyst
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <p className="muted">
            {ticket.epic
              ? `No Confluence page is linked to the epic ${ticket.epic}.`
              : 'This ticket belongs to no epic, so it has no business requirement (FA) – e.g. a bug fix.'}{' '}
            The analyst checks the ticket itself and drafts a comment with questions – it is posted in Jira
            only after your OK.
          </p>
          <button
            type="button"
            className="ghost"
            disabled={chat.busy}
            onClick={() => void chat.start({ agent: 'check', input: ticket.key })}
          >
            Check the ticket with the analyst
          </button>
        </>
      )}
      {detail.description.trim() ? (
        <details>
          <summary>Description in Jira</summary>
          <pre className="ticket-description">{detail.description}</pre>
        </details>
      ) : null}
      {chat.error ? <p className="error">{chat.error}</p> : null}
    </section>
  );
}

function Design({ detail, reload }: { detail: TicketDetail; reload: () => void }) {
  const { project } = useSession();
  const { ticket } = detail;
  const [style, setStyle] = useStyle(ticket.key);
  const chat = useStart();
  const [error, setError] = useState<string>();

  const review = async (testCase: Case) => {
    setError(undefined);
    try {
      await api.saveCase(testCase.project, { ...bodyOf(testCase), status: 'reviewed' });
      reload();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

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
        Drafts go into the regression library of <strong>{project}</strong>, each naming {ticket.key}. Review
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

function Publish({ detail, reload }: { detail: TicketDetail; reload: () => void }) {
  const candidates = detail.cases.filter(publishable);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [log, setLog] = useState<string[]>([]);

  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setChosen(next);
  };

  const publish = async () => {
    setBusy(true);
    const lines: string[] = [];
    for (const testCase of candidates.filter((candidate) => chosen.has(candidate.id))) {
      try {
        const result = await api.publishCase(testCase.project, testCase.id);
        lines.push(`${testCase.id}: ${result.created ? 'created' : 'updated'} in Octane`);
      } catch (failure) {
        lines.push(`${testCase.id}: ${(failure as Error).message}`);
      }
      setLog([...lines]);
    }
    setBusy(false);
    setChosen(new Set());
    reload();
  };

  const inOctane = detail.cases.filter((testCase) => testCase.octane);

  return (
    <section className="panel" aria-labelledby="step-publish">
      <h2 id="step-publish">3 Publish to Octane</h2>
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
            {busy ? 'Publishing…' : `Publish ${plural(chosen.size, 'case')} to Octane`}
          </button>
          {!detail.octaneLink ? (
            <p className="muted">
              Octane is not set up –{' '}
              <button type="button" className="link" onClick={() => navigate('/connections')}>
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

/** What the planner gets to automate the chosen cases of a ticket. */
export function automationRequest(detail: TicketDetail, ids: string[]): string {
  const chosen = detail.cases.filter((testCase) => ids.includes(testCase.id));
  return [
    `Automate these library cases of ticket ${detail.ticket.key} ("${detail.ticket.summary}"):`,
    ...chosen.map(
      (testCase) => `- ${testCase.id} ${testCase.title} – projects/${testCase.project}/${testCase.file}`,
    ),
    '',
    "Plan one spec per behaviour, reuse the Screenplay blocks of the capability, link every test to its case with testCase('<id>'),",
    'and add each spec to "specs" of its case.',
  ].join('\n');
}

function Automate({ detail }: { detail: TicketDetail }) {
  const { project } = useSession();
  const chat = useStart();
  const [chosen, setChosen] = useState<Set<string>>(
    () => new Set(detail.automation.filter((entry) => entry.suggested).map((entry) => entry.id)),
  );
  const byId = new Map(detail.cases.map((testCase) => [testCase.id, testCase]));
  const toggle = (id: string) => {
    const next = new Set(chosen);
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    setChosen(next);
  };

  return (
    <section className="panel" aria-labelledby="step-automate">
      <h2 id="step-automate">4 Automate a selection</h2>
      <p className="muted">
        COVA suggests cases by the{' '}
        <a
          href="/files?path=requirements/automation-criteria.md"
          onClick={(event) => {
            event.preventDefault();
            navigate(`/files?path=${encodeURIComponent('requirements/automation-criteria.md')}`);
          }}
        >
          automation criteria
        </a>{' '}
        – you decide.
      </p>
      {detail.automation.length === 0 ? (
        <p className="muted">No case to automate yet – design the cases first.</p>
      ) : (
        <>
          <table className="table" aria-label="Automation suggestions">
            <thead>
              <tr>
                <th>Automate</th>
                <th>Case</th>
                <th>Points</th>
                <th>Why</th>
              </tr>
            </thead>
            <tbody>
              {detail.automation.map((entry) => (
                <tr key={entry.id}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`Automate ${entry.id}`}
                      checked={chosen.has(entry.id)}
                      disabled={entry.excluded === 'already automated'}
                      onChange={() => toggle(entry.id)}
                    />
                  </td>
                  <td>
                    {entry.id} {byId.get(entry.id)?.title}
                    {entry.suggested ? <span className="badge ok">suggested</span> : null}
                  </td>
                  <td>{entry.score}</td>
                  <td className="muted">{entry.excluded ?? (entry.reasons.join(' · ') || '–')}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <button
            type="button"
            className="primary"
            disabled={chat.busy || chosen.size === 0 || !project}
            onClick={() =>
              void chat.start({ agent: 'plan', project, input: automationRequest(detail, [...chosen]) })
            }
          >
            {chat.busy ? 'Starting…' : `Plan the automation of ${plural(chosen.size, 'case')}`}
          </button>
        </>
      )}
      {chat.error ? <p className="error">{chat.error}</p> : null}
    </section>
  );
}

function Verify({ detail }: { detail: TicketDetail }) {
  const { project, stage } = useSession();
  const tasks = useTasks();
  const automated = detail.cases.filter((testCase) => testCase.specs.length > 0);
  const specs = [...new Set(automated.flatMap((testCase) => testCase.specs.map((spec) => spec.file)))];

  const run = async () => {
    if (project && stage) {
      await tasks.start('run', project, { stage: stage.name, targets: specs }); // shows the live run
    }
  };

  return (
    <section className="panel" aria-labelledby="step-verify">
      <h2 id="step-verify">5 Verify</h2>
      {automated.length === 0 ? (
        <p className="muted">No case of {detail.ticket.key} is automated yet.</p>
      ) : (
        <>
          <ul className="plain" aria-label="Automated cases">
            {automated.map((testCase) => (
              <li key={testCase.id}>
                {testCase.id} {testCase.title}{' '}
                {testCase.local ? (
                  <span className={`badge result ${testCase.local.status}`}>
                    {testCase.local.status} on {testCase.local.stage}
                  </span>
                ) : (
                  <span className="muted">· not run here yet</span>
                )}
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="primary"
            disabled={tasks.busy || !stage || specs.length === 0}
            onClick={() => void run()}
          >
            Run {plural(specs.length, 'spec')} on {stage?.name ?? '…'}
          </button>
        </>
      )}
      <p className="muted">
        The nightly Jenkins job runs everything on test00, the acceptance stage of all team branches –{' '}
        <button type="button" className="link" onClick={() => navigate('/results')}>
          see Results
        </button>
        .
      </p>
    </section>
  );
}
