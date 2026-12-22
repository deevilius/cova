import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';

import { useAction } from '../action';
import {
  type AgentInfo,
  api,
  type ChatItem,
  type ChatState,
  type ChatTool,
  editorLink,
  type FormField,
  type NextStep,
} from '../api';
import { isOpen, useChat } from '../chat';
import { Markdown } from '../components/Markdown';
import { FileLink, repoPath } from '../files';
import { navigate } from '../routes';
import { syncLabel, useSync } from '../sync';
import { useSession } from '../session';
import { useTasks } from '../task';

/** The library cases preset: the planner writes draft cases for `qa/library/` (decision 0004). */
const LIBRARY_CASES = 'library-cases';

/** The two groups of the picker – the same as `agentGroups` of the CLI. */
const groups: Record<AgentInfo['group'], { title: string; hint: string }> = {
  analysis: {
    title: 'Test analysis & manual testing',
    hint: 'Requirements, test cases and Gherkin for Octane, exploration.',
  },
  automation: {
    title: 'Test automation',
    hint: 'Playwright + Serenity/JS: test plans, Screenplay code and specs, fixing and reviewing them.',
  },
};

const statusText: Record<ChatState['status'], string> = {
  starting: 'Starting GitHub Copilot …',
  working: 'The agent is working …',
  waiting: 'The agent waits for you',
  idle: 'Your turn',
  ended: 'Session ended',
  failed: 'Session failed',
};

const toolIcon: Record<ChatTool['status'], string> = {
  pending: '○',
  in_progress: '◌',
  completed: '✔',
  failed: '✘',
};

/** Agents: the COVA agents as a chat, with the guard rails, approvals and audit log of `cova ai`. */
export function Assistant() {
  const chat = useChat();
  return isOpen(chat) || chat?.status === 'ended' || chat?.status === 'failed' ? (
    // a new chat starts with a fresh screen: the picker of the next step must not stay in front of it
    <ChatScreen key={chat!.id} chat={chat!} />
  ) : (
    <AgentPicker />
  );
}

interface Preset {
  agent: string;
  input: string;
  /** The ticket the work belongs to. */
  ticket?: string;
}

function AgentPicker({ preset }: { preset?: Preset }) {
  const { project } = useSession();
  const [agents, setAgents] = useState<AgentInfo[]>();
  const [chosen, setChosen] = useState<string | undefined>(preset?.agent);
  const [input, setInput] = useState(preset?.input ?? '');
  const [gherkin, setGherkin] = useState(false);
  const action = useAction();

  useEffect(() => {
    api.agents().then(setAgents, () => setAgents([]));
  }, []);

  const agent = agents?.find((candidate) => candidate.shortcut === chosen);
  const library = chosen === LIBRARY_CASES;

  const start = (event: FormEvent) => {
    event.preventDefault();
    void action.run(() =>
      api.startChat({
        agent: library ? 'plan' : chosen!,
        ...((library || agent?.project) && project ? { project } : {}),
        ...(input.trim() ? { input: input.trim() } : {}),
        ...(library ? { libraryCases: true } : {}),
        ...(library && gherkin ? { gherkin: true } : {}),
        ...(preset?.ticket ? { ticket: preset.ticket } : {}),
      }),
    );
  };

  const card = (candidate: AgentInfo) => (
    <AgentCard
      key={candidate.shortcut}
      title={candidate.title}
      hint={candidate.hint}
      selected={chosen === candidate.shortcut}
      onSelect={() => setChosen(candidate.shortcut)}
    />
  );

  const analysis = agents?.filter((candidate) => candidate.group === 'analysis') ?? [];
  const analysisFirst = analysis.filter((candidate) => candidate.shortcut === 'check');
  const analysisRest = analysis.filter((candidate) => candidate.shortcut !== 'check');

  return (
    <div className="screen">
      <h1>Agents</h1>
      <p className="lead">
        The COVA agents of <code>.github/agents</code>, through GitHub Copilot – for test analysis and for
        test automation. Every command and every change asks you first – the guard rails and the audit log of{' '}
        <code>cova ai</code> apply.
      </p>
      {(Object.keys(groups) as Array<AgentInfo['group']>).map((group) => (
        <section key={group} className="agent-group" aria-labelledby={`agent-group-${group}`}>
          <h2 id={`agent-group-${group}`}>{groups[group].title}</h2>
          <p className="muted">{groups[group].hint}</p>
          <div className="agent-grid" role="radiogroup" aria-label={groups[group].title}>
            {group === 'analysis' ? (
              // requirement analysis, then the test cases from it, then exploration
              <>
                {analysisFirst.map(card)}
                <AgentCard
                  title="Generate test cases"
                  hint="Jira ticket or Confluence page → draft manual and automated cases for the library, published to Octane"
                  selected={library}
                  onSelect={() => setChosen(LIBRARY_CASES)}
                />
                {analysisRest.map(card)}
              </>
            ) : (
              agents?.filter((candidate) => candidate.group === group).map(card)
            )}
          </div>
        </section>
      ))}
      {chosen ? (
        <form className="panel form" onSubmit={start}>
          <label className="field">
            <span>
              {library
                ? 'Jira ticket, Confluence page (URL or id) or a description'
                : (agent?.ask ?? 'Anything the agent should know (optional)')}
            </span>
            <textarea
              rows={4}
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={library ? 'SHOP-1234 or https://confluence…/pages/123456' : ''}
            />
          </label>
          {library ? (
            <label className="check">
              <input
                type="checkbox"
                checked={gherkin}
                onChange={(event) => setGherkin(event.target.checked)}
              />
              Also write Gherkin scenarios (Given/When/Then) for each case
            </label>
          ) : null}
          <p className="muted">
            {library || agent?.project ? (
              <>
                Project <strong>{project}</strong> ·{' '}
              </>
            ) : null}
            Runs in the repository root with your GitHub Copilot licence. Nothing is sent anywhere else.
          </p>
          <div className="actions">
            <button type="submit" className="primary" disabled={action.busy}>
              {action.busy ? 'Starting…' : 'Start'}
            </button>
          </div>
          {action.error ? <p className="error">{action.error}</p> : null}
        </form>
      ) : null}
    </div>
  );
}

function AgentCard({
  title,
  hint,
  selected,
  onSelect,
}: {
  title: string;
  hint: string;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      className={`agent-card${selected ? ' on' : ''}`}
      onClick={onSelect}
    >
      <strong>{title}</strong>
      <span className="muted">{hint}</span>
    </button>
  );
}

function ChatScreen({ chat }: { chat: ChatState }) {
  const action = useAction();
  const [text, setText] = useState('');
  const [next, setNext] = useState<Preset>();
  const end = useRef<HTMLDivElement>(null);
  const open = isOpen(chat);

  useEffect(() => {
    if (typeof end.current?.scrollIntoView === 'function') {
      end.current.scrollIntoView({ block: 'end' });
    }
  }, [chat.items.length, chat.status]);

  if (next) {
    return <AgentPicker preset={next} />;
  }

  const send = () => {
    const message = text.trim();
    if (!message) {
      return;
    }
    void action.run(async () => {
      await api.sendChat(message);
      setText('');
    });
  };

  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className="screen chat-screen">
      <div className="title-row">
        <div>
          <h1>{chat.title}</h1>
          <p className="muted">
            {chat.ticket ? (
              <>
                <a
                  href={`/tickets/${chat.ticket}`}
                  onClick={(event) => {
                    event.preventDefault();
                    navigate(`/tickets/${chat.ticket}`);
                  }}
                >
                  {chat.ticket}
                </a>{' '}
                ·{' '}
              </>
            ) : null}
            {chat.project ? `${chat.project} · ` : ''}
            <span className={`status ${chat.status}`} role="status">
              {statusText[chat.status]}
            </span>
          </p>
        </div>
        <div className="actions">
          {chat.status === 'working' ? (
            <button type="button" className="ghost" onClick={() => void action.run(api.cancelChat)}>
              Stop
            </button>
          ) : null}
          {open ? (
            <button type="button" className="ghost" onClick={() => void action.run(api.endChat)}>
              End session
            </button>
          ) : (
            <button type="button" className="primary" onClick={() => setNext({ agent: '', input: '' })}>
              New chat
            </button>
          )}
        </div>
      </div>

      <ol className="chat" aria-label="Conversation">
        {chat.items.map((item) => (
          <li key={item.id} className={`chat-item ${item.kind}`}>
            <Item
              item={item}
              onError={(message) => void action.run(() => Promise.reject(new Error(message)))}
            />
          </li>
        ))}
      </ol>
      <div ref={end} />

      {chat.error ? <p className="error">{chat.error}</p> : null}
      {action.error ? <p className="error">{action.error}</p> : null}

      {open ? (
        <div className="composer">
          <textarea
            aria-label="Your message to the agent"
            rows={3}
            value={text}
            disabled={chat.status !== 'idle'}
            placeholder={
              chat.status === 'idle'
                ? 'Answer the agent – Enter sends, Shift+Enter is a new line'
                : statusText[chat.status]
            }
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKey}
          />
          <button
            type="button"
            className="primary"
            onClick={send}
            disabled={chat.status !== 'idle' || !text.trim()}
          >
            Send
          </button>
        </div>
      ) : (
        <Summary chat={chat} onNext={setNext} />
      )}
    </div>
  );
}

function Item({ item, onError }: { item: ChatItem; onError: (message: string) => void }) {
  switch (item.kind) {
    case 'user':
      return <div className="bubble">{item.text}</div>;
    case 'agent':
      return <Markdown text={item.text} />;
    case 'warning':
      return <p className="warning-line">{item.text}</p>;
    case 'tool':
      return <ToolStep tool={item.tool} />;
    case 'permission':
      return <Permission item={item} onError={onError} />;
    case 'question':
      return <Question item={item} onError={onError} />;
  }
}

function ToolStep({ tool }: { tool: ChatTool }) {
  const details = tool.command || tool.diffs.length > 0;
  const label = tool.files.length > 0 && tool.kind === 'edit' ? `Edit ${tool.files.join(', ')}` : tool.title;
  return details ? (
    <details className={`tool ${tool.status}`}>
      <summary>
        <span className="tool-icon">{toolIcon[tool.status]}</span> {label}
      </summary>
      <ToolDetails tool={tool} />
    </details>
  ) : (
    <div className={`tool ${tool.status}`}>
      <span className="tool-icon">{toolIcon[tool.status]}</span> {label}
    </div>
  );
}

function ToolDetails({ tool }: { tool: ChatTool }) {
  return (
    <>
      {tool.command ? <pre className="command">{tool.command}</pre> : null}
      {tool.diffs.map((diff) => (
        <div key={diff.path} className="diff">
          <div className="mono">{diff.oldText === undefined ? `new file ${diff.path}` : diff.path}</div>
          {diff.oldText !== undefined ? <pre className="removed">{diff.oldText}</pre> : null}
          <pre className="added">{diff.newText}</pre>
        </div>
      ))}
    </>
  );
}

function Permission({
  item,
  onError,
}: {
  item: Extract<ChatItem, { kind: 'permission' }>;
  onError: (message: string) => void;
}) {
  const [sending, setSending] = useState(false);
  const what = item.tool.command !== undefined ? 'run' : item.tool.kind === 'edit' ? 'change' : 'do';
  return (
    <div className={`approval${item.answer ? ' answered' : ''}`} role="group" aria-label="Approval">
      <strong>
        The agent wants to {what}: {item.tool.title}
      </strong>
      <ToolDetails tool={item.tool} />
      {item.answer ? (
        <p className="muted">{item.answer}</p>
      ) : (
        <div className="actions start">
          {item.choices.map((choice) => (
            <button
              key={choice.value}
              type="button"
              disabled={sending}
              className={/deny|reject/i.test(choice.label) ? 'ghost' : 'primary'}
              onClick={() => {
                setSending(true);
                api.answerChat(item.id, { value: choice.value }).catch((failure: Error) => {
                  setSending(false);
                  onError(failure.message);
                });
              }}
            >
              {choice.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function Question({
  item,
  onError,
}: {
  item: Extract<ChatItem, { kind: 'question' }>;
  onError: (message: string) => void;
}) {
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    Object.fromEntries(
      item.fields.map((field) => [field.name, field.initial ?? (field.kind === 'confirm' ? false : '')]),
    ),
  );
  const [sending, setSending] = useState(false);
  const answer = (body: { content?: Record<string, unknown>; decline?: boolean }) => {
    setSending(true);
    api.answerChat(item.id, body).catch((failure: Error) => {
      setSending(false);
      onError(failure.message);
    });
  };
  const several = item.fields.length > 1;
  return (
    <form
      className={`approval question${item.answer ? ' answered' : ''}`}
      aria-label="Question"
      onSubmit={(event) => {
        event.preventDefault();
        answer({
          content: Object.fromEntries(
            item.fields.map((field) => [
              field.name,
              field.kind === 'number' ? Number(values[field.name]) : values[field.name],
            ]),
          ),
        });
      }}
    >
      {several || item.fields.length === 0 ? <strong>{item.message}</strong> : null}
      {item.fields.map((field) => (
        <FieldInput
          key={field.name}
          field={field}
          value={values[field.name]}
          disabled={Boolean(item.answer) || sending}
          onChange={(value) => setValues({ ...values, [field.name]: value })}
        />
      ))}
      {item.answer ? (
        <p className="muted">{item.answer === 'accepted' ? 'Answered' : 'Declined'}</p>
      ) : (
        <div className="actions start">
          <button type="submit" className="primary" disabled={sending}>
            Answer
          </button>
          <button
            type="button"
            className="ghost"
            disabled={sending}
            onClick={() => answer({ decline: true })}
          >
            Decline
          </button>
        </div>
      )}
    </form>
  );
}

function FieldInput({
  field,
  value,
  disabled,
  onChange,
}: {
  field: FormField;
  value: unknown;
  disabled: boolean;
  onChange: (value: unknown) => void;
}) {
  const label = (
    <span>
      {field.message}
      {field.hint ? <span className="muted"> – {field.hint}</span> : null}
    </span>
  );
  switch (field.kind) {
    case 'select':
      return (
        <label className="field">
          {label}
          <select
            value={String(value ?? '')}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          >
            <option value="" disabled>
              Choose …
            </option>
            {field.options?.map((option) => (
              <option key={option}>{option}</option>
            ))}
          </select>
        </label>
      );
    case 'confirm':
      return (
        <label className="check">
          <input
            type="checkbox"
            checked={value === true}
            disabled={disabled}
            onChange={(event) => onChange(event.target.checked)}
          />
          {label}
        </label>
      );
    default:
      return (
        <label className="field">
          {label}
          <input
            type={field.kind === 'number' ? 'number' : 'text'}
            required={field.required}
            value={String(value ?? '')}
            disabled={disabled}
            onChange={(event) => onChange(event.target.value)}
          />
        </label>
      );
  }
}

function Summary({ chat, onNext }: { chat: ChatState; onNext: (next: Preset) => void }) {
  const { stage, info } = useSession();
  const tasks = useTasks();
  const sync = useSync();
  const root = info.root;
  const runStep = (step: Extract<NextStep, { run: string[] }>) =>
    chat.project && stage && void tasks.start('run', chat.project, { stage: stage.name, targets: step.run });
  return (
    <section className="panel" aria-label="Summary">
      <h3>{chat.changedFiles?.length ? 'Changed files' : 'No files changed'}</h3>
      {chat.changedFiles?.length ? (
        <ul className="plain mono">
          {chat.changedFiles.map((file) => (
            <li key={file}>
              {repoPath(file) ? (
                <>
                  <FileLink path={file} />{' '}
                  {root ? (
                    <a className="muted small" href={editorLink(root, file)} title="Open in VS Code">
                      VS Code
                    </a>
                  ) : null}
                </>
              ) : root ? (
                <a href={editorLink(root, file)}>{file}</a>
              ) : (
                file
              )}
            </li>
          ))}
        </ul>
      ) : null}
      <p className="muted">
        {sync?.enabled
          ? `Studio syncs these changes to your branch ${sync.branch ?? ''} (${syncLabel(sync).toLowerCase()}). Use “Share for review” in the header when they are ready.`
          : 'Review the changes in Git before you commit – AI-assisted commits are marked by the git hooks.'}
      </p>
      <dl className="facts">
        {chat.sessionId && !info.practice ? (
          <div className="fact">
            <dt>Continue in the terminal</dt>
            <dd className="mono">copilot --resume={chat.sessionId}</dd>
          </div>
        ) : null}
        {chat.audit ? (
          <div className="fact">
            <dt>Audit log</dt>
            <dd className="mono">{chat.audit}</dd>
          </div>
        ) : null}
      </dl>
      {chat.next?.length ? (
        <div className="actions start">
          {chat.next.map((step) =>
            'run' in step ? (
              <button
                key={step.label}
                type="button"
                className="primary"
                disabled={tasks.busy}
                onClick={() => runStep(step)}
              >
                {step.label}
              </button>
            ) : (
              <button
                key={step.label}
                type="button"
                className="primary"
                onClick={() =>
                  onNext({
                    agent: shortcutOf(step.agent),
                    input: step.input,
                    ...(chat.ticket ? { ticket: chat.ticket } : {}),
                  })
                }
              >
                {step.label}
              </button>
            ),
          )}
        </div>
      ) : null}
      {chat.ticket ? (
        <div className="actions start">
          <button
            type="button"
            className={chat.next?.length ? 'ghost' : 'primary'}
            onClick={() => navigate(`/tickets/${chat.ticket}`)}
          >
            Back to {chat.ticket}
          </button>
        </div>
      ) : null}
      {tasks.error ? <p className="error">{tasks.error}</p> : null}
    </section>
  );
}

/** `planner` → `plan`, `generator` → `write`: the next step names the agent, the picker its shortcut. */
function shortcutOf(agent: string): string {
  return (
    {
      planner: 'plan',
      generator: 'write',
      healer: 'heal',
      reviewer: 'review',
      explorer: 'explore',
      analyst: 'check',
    }[agent] ?? agent
  );
}
