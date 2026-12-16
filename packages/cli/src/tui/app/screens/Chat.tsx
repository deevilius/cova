import { Box, Text, useInput } from 'ink';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { AcpUnavailable } from '../../../acp/session.js';
import { agentChatRequest, agents, nextSteps, type NextStep, runAgent } from '../../../commands/agent.js';
import type { FormField } from '../../../ui/agentChat.js';
import { inkColor, style, symbols } from '../../../ui/theme.js';
import { useQuestionActive } from '../../components/Embedded.js';
import { ChatController } from '../chat/controller.js';
import { diffText, renderMarkdown } from '../chat/markdown.js';
import { type ChatAsk, type ChatEntry, type ChatState, type FileChange, wrapText } from '../chat/model.js';
import { useApi, useContentSize, useHints, useScreenInput, useScreenState } from '../context.js';
import { type Field, Form, textValue, type Values } from '../form/Form.js';
import * as model from '../model.js';
import type { ChatRoute } from '../model.js';
import { Loading, Title } from './common.js';

/** Steps in a row that fold into one line (unless they are shown with Ctrl+O). */
const FOLD = 3;

const stepLine = (entry: Extract<ChatEntry, { kind: 'step' }>) => {
  const mark =
    entry.status === 'done'
      ? style.green(symbols.ok)
      : entry.status === 'failed'
        ? style.red(symbols.fail)
        : style.dim('…');
  return `${mark} ${style.dim(entry.label)}`;
};

/**
 * The conversation as lines of the given width: a header line whenever the speaker changes (you, the agent), the
 * messages below it indented, the agent's Markdown rendered, and steps that are done folded into one line when there
 * are {@link FOLD} or more in a row (`allSteps` shows each). Steps belong to the agent's part.
 */
export function transcriptLines(
  entries: ChatEntry[],
  width: number,
  { allSteps = false, agent = 'agent' }: { allSteps?: boolean; agent?: string } = {},
): string[] {
  const text = Math.max(10, width - 2);
  const lines: string[] = [];
  let speaker: 'you' | 'agent' | undefined;
  const header = (who: 'you' | 'agent') => {
    if (speaker === who) {
      return;
    }
    speaker = who;
    const badge = who === 'you' ? style.onSecondary(' You ') : style.onAccent(` ${agent} `);
    const used = who === 'you' ? 5 : agent.length + 2;
    // a space: an empty Text takes no row in Ink
    if (lines.length > 0) {
      lines.push(' ');
    }
    lines.push(`${badge} ${style.dim('─'.repeat(Math.max(0, width - used - 1)))}`);
  };
  const body = (line: string) => `  ${line}`;
  for (let index = 0; index < entries.length; index++) {
    const entry = entries[index]!;
    switch (entry.kind) {
      case 'you':
        header('you');
        lines.push(...wrapText(entry.text, text).map(body));
        break;
      case 'agent':
        header('agent');
        lines.push(...renderMarkdown(entry.text.trim(), text).map(body));
        break;
      case 'step': {
        header('agent');
        let last = index;
        while (
          entries[last + 1]?.kind === 'step' &&
          (entries[last + 1] as { status: string }).status !== 'running'
        ) {
          last++;
        }
        const run = entries.slice(index, last + 1) as Array<Extract<ChatEntry, { kind: 'step' }>>;
        if (!allSteps && run.length >= FOLD && entry.status !== 'running') {
          const failed = run.filter((step) => step.status === 'failed').length;
          lines.push(
            body(
              `${failed > 0 ? style.yellow('▸') : style.green('▸')} ${style.dim(`${run.length} steps${failed > 0 ? `, ${failed} failed` : ''} · last: ${run.at(-1)!.label}`)}`,
            ),
          );
          index = last;
        } else {
          lines.push(body(stepLine(entry)));
        }
        break;
      }
      case 'note': {
        const color = entry.tone === 'error' ? style.red : entry.tone === 'warn' ? style.yellow : style.dim;
        const indent = speaker ? body : (line: string) => line;
        lines.push(
          ...wrapText(entry.text, speaker ? text - 2 : text).map((line, row) =>
            indent(
              `${row === 0 ? color(entry.tone === 'info' ? symbols.info : symbols.warn) : ' '} ${color(line)}`,
            ),
          ),
        );
        break;
      }
    }
  }
  return lines;
}

/** The fields of an agent's question as a form. */
export function questionFields(fields: FormField[]): Field[] {
  return fields.map((field): Field => {
    const label = field.message.length > 40 ? `${field.message.slice(0, 39)}…` : field.message;
    if (field.kind === 'select') {
      return {
        kind: 'choice',
        name: field.name,
        label,
        options: (field.options ?? []).map((value) => ({ value })),
        hint: field.hint,
        required: field.required,
      };
    }
    if (field.kind === 'confirm') {
      return {
        kind: 'choice',
        name: field.name,
        label,
        options: [{ value: 'yes' }, { value: 'no' }],
        hint: field.hint,
      };
    }
    return {
      kind: 'text',
      name: field.name,
      label,
      hint: field.hint,
      validate: (value) =>
        field.kind === 'number' && value?.trim() && Number.isNaN(Number(value))
          ? 'A number, please'
          : field.required && !value?.trim()
            ? 'Required'
            : undefined,
    };
  });
}

/** The answer to a question in the types the agent asked for. */
export function questionContent(fields: FormField[], values: Values): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => {
      const value = textValue(values[field.name]);
      return [
        field.name,
        field.kind === 'confirm' ? value === 'yes' : field.kind === 'number' && value ? Number(value) : value,
      ];
    }),
  );
}

interface LiveChat {
  controller: ChatController;
}

/** Starts the chat of a route once; it keeps running when the screen is left (the menu is locked anyway). */
function useChat(route: ChatRoute): ChatController | undefined {
  const api = useApi();
  const [live, setLive] = useScreenState<LiveChat | undefined>(`chat.${route.id}`, undefined);
  useEffect(() => {
    if (live) {
      return;
    }
    let controller: ChatController;
    try {
      controller = new ChatController(
        agentChatRequest(route.agent, { project: route.project, input: route.input }),
      );
    } catch (error) {
      api.store.set((current) => model.openAgent(current, route.agent)); // first: navigating clears the toast
      api.toast(error instanceof Error ? error.message : String(error), 'error');
      return;
    }
    api.onExit(() => controller.end());
    setLive({ controller });
    void api
      .task(
        `${agents[route.agent].title} – chat`,
        async () => {
          try {
            await controller.run();
            return undefined;
          } catch (error) {
            if (error instanceof AcpUnavailable) {
              return error;
            }
            throw error;
          }
        },
        { onInterrupt: () => controller.interrupt() },
      )
      .then(async (unavailable) => {
        if (unavailable) {
          api.store.set((current) => model.openAgent(current, route.agent));
          await api.terminal(`${agents[route.agent].title} – GitHub Copilot CLI (exit with /exit)`, () => {
            console.log(
              style.yellow(`${symbols.warn} ${unavailable.message} Handing over to Copilot CLI instead.\n`),
            );
            return runAgent(route.agent, { project: route.project, input: route.input }, { handover: true });
          });
        }
      });
  }, [route.id]);
  return live?.controller;
}

/** A chat with a COVA agent: the conversation, the step it runs, and what it waits for from you. */
export function Chat({ route }: { route: ChatRoute }) {
  const controller = useChat(route);
  return controller ? (
    <ChatView route={route} controller={controller} />
  ) : (
    <Loading text="Starting the chat …" />
  );
}

function ChatView({ route, controller }: { route: ChatRoute; controller: ChatController }) {
  const api = useApi();
  const { width, height } = useContentSize();
  const state = useSyncExternalStore(controller.subscribe, controller.get);
  const [scroll, setScroll] = useState(0);
  const [allSteps, setAllSteps] = useState(false);
  const definition = agents[route.agent];

  const ask = state.ask;
  const steps = state.phase === 'ended' ? nextSteps(route.agent, state.changedFiles, route.project) : [];
  const bottom = bottomHeight(state, steps, width);
  const rows = Math.max(3, height - 2 - bottom - 1);
  const lines = transcriptLines(state.entries, width, { allSteps, agent: route.agent });
  const maxScroll = Math.max(0, lines.length - rows);
  const offset = Math.min(scroll, maxScroll);
  // more than fits: the box cuts off at the top, the estimate above only sets the page size
  const shown = lines.slice(Math.max(0, lines.length - height - offset), lines.length - offset);

  useHints(
    ask?.kind === 'permission'
      ? 'y allow once · n or Esc deny · PgUp/PgDn scroll · Ctrl+O all steps'
      : ask?.kind === 'reply'
        ? 'Enter send · empty Enter or Esc: done · PgUp/PgDn scroll · Ctrl+C ends'
        : ask?.kind === 'form'
          ? 'Tab/↑↓ field · Enter answer · Esc cancel · PgUp/PgDn scroll'
          : state.phase === 'ended'
            ? '↑↓ choose · Enter go · PgUp/PgDn scroll'
            : 'Ctrl+C stops the step, twice ends the chat · PgUp/PgDn scroll · Ctrl+O all steps',
  );

  useScreenInput((input, key) => {
    if (key.ctrl && input === 'o') {
      setAllSteps(!allSteps);
    } else if (key.pageUp) {
      setScroll(Math.min(maxScroll, offset + rows - 1));
    } else if (key.pageDown) {
      setScroll(Math.max(0, offset - rows + 1));
    } else {
      return false;
    }
    return true;
  });

  const goTo = (step: NextStep | undefined) => {
    if (!step) {
      api.store.set((current) => model.openAgent(current, route.agent));
    } else if ('agent' in step) {
      api.store.set((current) =>
        model.startChat(current, { agent: step.agent, project: route.project, input: step.input }),
      );
    } else if (route.project) {
      api.startRun([route.project], { extraArgs: step.run });
    }
  };

  return (
    <Box flexDirection="column" height={height} overflow="hidden">
      <Title
        title={definition.title}
        subtitle={`${definition.id}${route.project ? ` · ${route.project.name}` : ''} · GitHub Copilot CLI`}
      />
      {/* the newest lines stay at the bottom; what does not fit is cut off at the top */}
      <Box flexDirection="column" flexGrow={1} flexShrink={1} justifyContent="flex-end" overflow="hidden">
        {shown.map((line, index) => (
          <Text key={index} wrap="truncate-end">
            {line}
          </Text>
        ))}
      </Box>
      <Box height={1} flexShrink={0}>
        {state.activity && !ask ? (
          <Loading text={style.dim(state.activity)} />
        ) : offset > 0 ? (
          <Text>{style.dim(`↓ ${offset} more lines – PgDn`)}</Text>
        ) : null}
      </Box>
      {ask?.kind === 'permission' ? (
        <Permission key={ask.label} ask={ask} width={width} onAnswer={(value) => controller.answer(value)} />
      ) : ask?.kind === 'form' ? (
        <Question ask={ask} onAnswer={(content) => controller.answer(content)} />
      ) : ask?.kind === 'reply' ? (
        <Reply onAnswer={(text) => controller.answer(text)} />
      ) : state.phase === 'ended' ? (
        <Ended state={state} steps={steps} onChoose={goTo} />
      ) : null}
    </Box>
  );
}

/** Rows the part below the conversation takes. */
function bottomHeight(state: ChatState, steps: NextStep[], width: number): number {
  const ask = state.ask;
  if (ask?.kind === 'permission') {
    return 2 + Math.min(2, wrapText(ask.label, width - 30).length) + changeRows(ask.changes);
  }
  if (ask?.kind === 'form') {
    return ask.fields.length + 4;
  }
  if (ask?.kind === 'reply') {
    return 2;
  }
  if (state.phase === 'ended') {
    return 4 + steps.length + 1 + (state.sessionId ? 1 : 0);
  }
  return 0;
}

/** Diff lines shown at most before a permission (the rest is counted). */
const DIFF_ROWS = 10;

const changeRows = (changes: FileChange[] | undefined) =>
  changes && changes.length > 0
    ? Math.min(
        DIFF_ROWS,
        changes.reduce((sum, change) => sum + 1 + change.lines.length, 0),
      ) + 2
    : 0;

/** What an edit would change: per file its name and the changed lines in colour, cut to {@link DIFF_ROWS}. */
export function changeLines(changes: FileChange[]): string[] {
  const all = changes.flatMap((change) => [
    style.bold(
      `${change.file}  ${style.green(`+${change.lines.filter((line) => line.kind === '+').length}`)} ${style.red(`-${change.lines.filter((line) => line.kind === '-').length}`)}`,
    ),
    ...change.lines.map(diffText),
  ]);
  return all.length > DIFF_ROWS
    ? [...all.slice(0, DIFF_ROWS - 1), style.dim(`… ${all.length - DIFF_ROWS + 1} more lines`)]
    : all;
}

function Permission({
  ask,
  width,
  onAnswer,
}: {
  ask: Extract<ChatAsk, { kind: 'permission' }>;
  width: number;
  onAnswer: (value: string | undefined) => void;
}) {
  const [cursor, setCursor] = useState(0);
  const active = useQuestionActive(true);
  useInput(
    (input, key) => {
      const allow = ask.choices.find((choice) => choice.label === 'Allow once');
      if (key.leftArrow || key.rightArrow) {
        setCursor((cursor + (key.leftArrow ? ask.choices.length - 1 : 1)) % ask.choices.length);
      } else if (key.return) {
        onAnswer(ask.choices[cursor]?.value);
      } else if (input === 'y' && allow) {
        onAnswer(allow.value);
      } else if (input === 'n' || key.escape) {
        onAnswer(ask.deny);
      }
    },
    { isActive: active },
  );
  const label = wrapText(ask.label, width - 30).slice(0, 2);
  return (
    <Box flexDirection="column" marginTop={1} flexShrink={0}>
      {ask.changes && ask.changes.length > 0 ? (
        <Box
          flexDirection="column"
          borderStyle="round"
          borderColor={inkColor('frame')}
          paddingX={1}
          marginBottom={0}
        >
          {changeLines(ask.changes).map((line, index) => (
            <Text key={index} wrap="truncate-end">
              {line}
            </Text>
          ))}
        </Box>
      ) : null}
      {label.map((line, index) => (
        <Text key={index} wrap="truncate-end">
          {index === 0
            ? `${style.yellow(symbols.warn)} The agent wants to ${ask.action}: ${style.bold(line)}`
            : `  ${style.bold(line)}`}
        </Text>
      ))}
      <Text>
        {'  '}
        {ask.choices
          .map((choice, index) =>
            index === cursor
              ? style.bold(style.accent(`[ ${choice.label} ]`))
              : style.dim(`  ${choice.label}  `),
          )
          .join('  ')}
      </Text>
    </Box>
  );
}

function Question({
  ask,
  onAnswer,
}: {
  ask: Extract<ChatAsk, { kind: 'form' }>;
  onAnswer: (content: Record<string, unknown> | undefined) => void;
}) {
  const fields = questionFields(ask.fields);
  const [values, setValues] = useState<Values>(() =>
    Object.fromEntries(
      ask.fields.flatMap((field) =>
        field.initial === undefined
          ? []
          : [[field.name, field.kind === 'confirm' ? (field.initial ? 'yes' : 'no') : String(field.initial)]],
      ),
    ),
  );
  return (
    <Box flexDirection="column" marginTop={1} flexShrink={0}>
      {ask.message ? (
        <Text wrap="truncate-end">{`${style.accent('?')} ${style.bold(ask.message)}`}</Text>
      ) : null}
      <Form
        fields={fields}
        values={values}
        onChange={setValues}
        onSubmit={(submitted) => onAnswer(questionContent(ask.fields, submitted))}
        onEscape={() => onAnswer(undefined)}
        submitLabel="Answer"
      />
    </Box>
  );
}

/** A line to answer the agent; empty or Esc ends the chat. */
function Reply({ onAnswer }: { onAnswer: (text: string | undefined) => void }) {
  const [draft, setDraft] = useState('');
  const active = useQuestionActive(true);
  useInput(
    (input, key) => {
      if (key.return) {
        onAnswer(draft.trim() || undefined);
      } else if (key.escape) {
        onAnswer(undefined);
      } else if (key.backspace || key.delete) {
        setDraft(draft.slice(0, -1));
      } else if (input && !key.ctrl && !key.meta && !key.tab && !key.upArrow && !key.downArrow) {
        setDraft(draft + input.replace(/[\r\n]+/g, ' '));
      }
    },
    { isActive: active },
  );
  return (
    <Box marginTop={1} flexShrink={0}>
      <Text wrap="truncate-start">
        {`${style.secondary('›')} ${draft ? draft : style.dim('Your answer to the agent – empty: done')}${style.accent('▌')}`}
      </Text>
    </Box>
  );
}

function Ended({
  state,
  steps,
  onChoose,
}: {
  state: ChatState;
  steps: NextStep[];
  onChoose: (step: NextStep | undefined) => void;
}) {
  const [values, setValues] = useState<Values>({ next: steps.length > 0 ? '0' : 'back' });
  const fields: Field[] = [
    {
      kind: 'list',
      name: 'next',
      label: 'Next',
      rows: steps.length + 1,
      options: [
        ...steps.map((step, index) => ({
          value: String(index),
          label: step.label,
          hint: 'agent' in step ? `cova ai ${agents[step.agent].shortcut}` : 'cova run',
        })),
        { value: 'back', label: 'Back to the form' },
      ],
    },
  ];
  return (
    <Box flexDirection="column" marginTop={1} flexShrink={0}>
      <Text wrap="truncate-end">
        {state.changedFiles.length > 0
          ? `${style.green(symbols.ok)} Changed: ${state.changedFiles.map((file) => style.cyan(file)).join(', ')}`
          : style.dim('No files changed.')}
      </Text>
      {state.sessionId ? (
        <Text wrap="truncate-end">
          {style.dim(`Continue in Copilot: copilot --resume=${state.sessionId}`)}
        </Text>
      ) : null}
      <Form
        fields={fields}
        values={values}
        onChange={setValues}
        onSubmit={(submitted) => onChoose(steps[Number(textValue(submitted.next))])}
        submitLabel="Go"
      />
    </Box>
  );
}
