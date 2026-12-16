import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AcpConnection } from '../src/acp/connection.js';
import { AcpUnavailable } from '../src/acp/session.js';
import type { ChatRequest } from '../src/ui/agentChat.js';
import { ChatController } from '../src/tui/app/chat/controller.js';
import * as chat from '../src/tui/app/chat/model.js';
import { questionContent, questionFields, transcriptLines } from '../src/tui/app/screens/Chat.js';
import { stripAnsi } from '../src/ui/theme.js';
import { keys, renderApp, settle } from './appHarness.js';
import { bank, shop } from './screenData.js';

const root = path.join(os.tmpdir(), 'cova-chat-test');
const planFile = path.join(root, 'projects', 'shop', 'qa', 'features', 'cart', 'plan.md');

interface Wire {
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
}

/** What the fake agent can do during a turn. */
interface Turn {
  update(update: Record<string, unknown>): void;
  /** Asks cova (permission, question) and waits for the answer. */
  ask(method: string, params: Record<string, unknown>): Promise<Record<string, unknown>>;
  /** The text of the prompt. */
  text: string;
}

/** A Copilot CLI in ACP mode that plays `turns` – one function per prompt, returning the stop reason. */
function fakeCopilot(turns: Array<(turn: Turn) => Promise<string>>, { acp = true, signedIn = true } = {}) {
  const toCova = new PassThrough();
  const fromCova = new PassThrough();
  const connection = new AcpConnection(toCova, fromCova);
  const sent: Wire[] = [];
  const answers = new Map<number | string, (result: Record<string, unknown>) => void>();
  let nextId = 100;
  let buffer = '';
  const send = (message: Wire) => toCova.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  const turn = (text: string): Turn => ({
    text,
    update: (update) => send({ method: 'session/update', params: { sessionId: 's1', update } }),
    ask: (method, params) =>
      new Promise((resolve) => {
        const id = nextId++;
        answers.set(id, resolve);
        send({ id, method, params: { sessionId: 's1', ...params } });
      }),
  });
  fromCova.setEncoding('utf8');
  fromCova.on('data', (chunk: string) => {
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, newline)) as Wire;
      buffer = buffer.slice(newline + 1);
      sent.push(message);
      if (!message.method && message.id !== undefined) {
        answers.get(message.id)?.(message.result as Record<string, unknown>);
        continue;
      }
      if (message.id === undefined) {
        continue; // a notification, e.g. session/cancel
      }
      const id = message.id;
      if (message.method === 'initialize') {
        if (acp) {
          send({ id, result: { protocolVersion: 1 } });
        } else {
          connection.close(new Error('unknown option --acp'));
        }
      } else if (message.method === 'session/new') {
        send(
          signedIn
            ? { id, result: { sessionId: 's1' } }
            : ({ id, error: { code: -32000, message: 'not signed in' } } as Wire),
        );
      } else if (message.method === 'session/prompt') {
        const play = turns.shift() ?? (async () => 'end_turn');
        const prompt = (message.params?.prompt as { text: string }[])[0]!.text;
        void play(turn(prompt)).then((stopReason) => send({ id, result: { stopReason } }));
      } else {
        send({ id, result: {} });
      }
    }
  });
  return { connection, sent, stop: vi.fn() };
}

const request: ChatRequest = {
  agent: 'cova-planner',
  title: 'Plan tests',
  firstPrompt: 'Plan tests for project shop.',
  workspaceRoot: root,
  version: '0.4.0',
  copilot: { command: 'copilot', args: [] },
};

/** A turn that reads the page, asks to write the plan and writes it. */
const planTurn = async (turn: Turn) => {
  turn.update({
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: 'I look at the **cart** first.' },
  });
  turn.update({
    sessionUpdate: 'tool_call',
    toolCallId: 't1',
    title: 'npx playwright-cli snapshot',
    kind: 'execute',
    status: 'in_progress',
  });
  turn.update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' });
  const answer = await turn.ask('session/request_permission', {
    toolCall: {
      toolCallId: 't2',
      title: 'Write cart.md',
      kind: 'edit',
      content: [{ type: 'diff', path: planFile, oldText: null, newText: '# Cart\n- remove a product' }],
    },
    options: [
      { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
      { optionId: 'always', name: 'Always', kind: 'allow_always' },
      { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
    ],
  });
  const allowed = (answer.outcome as { optionId?: string }).optionId === 'allow';
  turn.update({
    sessionUpdate: 'tool_call_update',
    toolCallId: 't2',
    kind: 'edit',
    status: allowed ? 'completed' : 'failed',
    content: [{ type: 'diff', path: planFile }],
  });
  turn.update({
    sessionUpdate: 'agent_message_chunk',
    content: { type: 'text', text: 'The plan is ready.' },
  });
  return 'end_turn';
};

describe('chat model', () => {
  it('collects text, steps and edits of the agent', () => {
    let state = chat.initialChat('Plan tests.');
    state = chat.addText(chat.addText(state, 'Hello '), 'there');
    state = chat.startStep(state, {
      toolCallId: 't1',
      title: 'npx   playwright-cli\nsnapshot',
      kind: 'execute',
    });
    expect(state.activity).toBe('npx playwright-cli snapshot');
    state = chat.updateStep(state, { toolCallId: 't1', status: 'failed' }, root);
    state = chat.updateStep(
      state,
      { toolCallId: 't2', kind: 'edit', status: 'completed', content: [{ type: 'diff', path: planFile }] },
      root,
    );
    expect(state.entries).toEqual([
      { kind: 'you', text: 'Plan tests.' },
      { kind: 'agent', text: 'Hello there' },
      { kind: 'step', id: 't1', label: 'npx playwright-cli snapshot', status: 'failed' },
      { kind: 'step', id: 't2', label: 'Edited projects/shop/qa/features/cart/plan.md', status: 'done' },
    ]);
    expect(chat.endChat(state, root).changedFiles).toEqual(['projects/shop/qa/features/cart/plan.md']);
  });

  it('says why a turn stopped and waits for the tester', () => {
    const state = chat.endTurn(chat.initialChat('x'), 'cancelled');
    expect(state.entries.at(-1)).toEqual({ kind: 'note', text: 'Stopped.', tone: 'warn' });
    expect(state.ask).toEqual({ kind: 'reply' });
    expect(chat.endTurn(chat.initialChat('x'), 'max_tokens').entries.at(-1)).toMatchObject({
      text: 'The agent stopped (max_tokens).',
    });
    expect(chat.sendReply(state, 'go on')).toMatchObject({ phase: 'working', ask: undefined });
  });

  it('wraps long lines at spaces', () => {
    expect(chat.wrapText('one two three four', 10)).toEqual(['one two', 'three four']);
    expect(chat.wrapText('abcdefghijklmnop', 10)).toEqual(['abcdefghij', 'klmnop']);
    expect(chat.wrapText('a\nb', 10)).toEqual(['a', 'b']);
  });

  it('shows the conversation with a header per speaker and marks for each kind of line', () => {
    const lines = transcriptLines(
      [
        { kind: 'you', text: 'Plan it' },
        { kind: 'agent', text: 'Use `cova run` **now**' },
        { kind: 'step', id: 't', label: 'snapshot', status: 'done' },
        { kind: 'note', text: 'Stopped.', tone: 'warn' },
      ],
      60,
      { agent: 'planner' },
    ).map(stripAnsi);
    expect(lines).toEqual([
      // the name is a badge (a space on each side), then a line to the right edge
      ` You  ${'─'.repeat(54)}`,
      '  Plan it',
      ' ',
      ` planner  ${'─'.repeat(50)}`,
      '  Use cova run now',
      // steps and notes stay under the agent's header
      '  ✔ snapshot',
      '  ▲ Stopped.',
    ]);
  });

  it('turns the questions of the agent into form fields and back', () => {
    const fields = [
      { name: 'area', kind: 'select' as const, message: 'Area', options: ['cart', 'login'], required: true },
      { name: 'deep', kind: 'confirm' as const, message: 'Deep?', required: false },
      { name: 'count', kind: 'number' as const, message: 'How many?', required: false },
    ];
    const form = questionFields(fields);
    expect(form.map((field) => field.kind)).toEqual(['choice', 'choice', 'text']);
    const count = form[2]!;
    expect(count.kind === 'text' && count.validate?.('x')).toBe('A number, please');
    expect(questionContent(fields, { area: 'cart', deep: 'yes', count: '3' })).toEqual({
      area: 'cart',
      deep: true,
      count: 3,
    });
  });
});

describe('chat controller', () => {
  it('asks for permissions, offers the answer and ends when the reply is empty', async () => {
    const copilot = fakeCopilot([planTurn]);
    const controller = new ChatController(request, { connect: () => copilot, bell: () => {} });
    const done = controller.run();
    await vi.waitFor(() => expect(controller.get().ask?.kind).toBe('permission'));
    const ask = controller.get().ask;
    // never "always allow"
    expect(ask?.kind === 'permission' && ask.choices).toEqual([
      { value: 'allow', label: 'Allow once' },
      { value: 'deny', label: 'Deny' },
    ]);
    controller.answer('allow');
    await vi.waitFor(() => expect(controller.get().ask?.kind).toBe('reply'));
    controller.answer('');
    const state = await done;
    expect(state.phase).toBe('ended');
    expect(state.changedFiles).toEqual(['projects/shop/qa/features/cart/plan.md']);
    expect(copilot.stop).toHaveBeenCalled();
  });

  it('stops the step on Ctrl+C, denies an open permission and ends on the second Ctrl+C', async () => {
    let finish: (reason: string) => void = () => {};
    const copilot = fakeCopilot([
      async (turn) => {
        const answer = await turn.ask('session/request_permission', {
          toolCall: { toolCallId: 't1', title: 'rm -rf target', kind: 'execute' },
          options: [
            { optionId: 'allow', name: 'Allow', kind: 'allow_once' },
            { optionId: 'deny', name: 'Deny', kind: 'reject_once' },
          ],
        });
        turn.update({
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: JSON.stringify(answer) },
        });
        return new Promise((resolve) => (finish = resolve));
      },
    ]);
    const controller = new ChatController(request, { connect: () => copilot, bell: () => {} });
    const done = controller.run();
    await vi.waitFor(() => expect(controller.get().ask?.kind).toBe('permission'));
    controller.interrupt();
    await vi.waitFor(() =>
      expect(controller.get().entries.at(-1)).toMatchObject({
        kind: 'agent',
        text: expect.stringContaining('"deny"'),
      }),
    );
    expect(copilot.sent.some((message) => message.method === 'session/cancel')).toBe(true);
    controller.interrupt();
    expect(controller.get().activity).toBe('Stopping …');
    controller.interrupt();
    finish('cancelled');
    expect((await done).phase).toBe('ended');
  });

  it('answers the questions of the agent', async () => {
    const copilot = fakeCopilot([
      async (turn) => {
        const answer = await turn.ask('elicitation/create', {
          mode: 'form',
          message: 'Which area?',
          requestedSchema: { properties: { area: { type: 'string', enum: ['cart', 'login'] } } },
        });
        turn.update({
          sessionUpdate: 'agent_message_chunk',
          content: { type: 'text', text: JSON.stringify(answer) },
        });
        return 'end_turn';
      },
    ]);
    const controller = new ChatController(request, { connect: () => copilot, bell: () => {} });
    const done = controller.run();
    await vi.waitFor(() => expect(controller.get().ask?.kind).toBe('form'));
    controller.answer({ area: 'login' });
    await vi.waitFor(() => expect(controller.get().ask?.kind).toBe('reply'));
    expect(controller.get().entries.at(-1)).toMatchObject({
      text: '{"action":"accept","content":{"area":"login"}}',
    });
    controller.end();
    expect((await done).phase).toBe('ended');
  });

  it('ends with the error when the session cannot start', async () => {
    const copilot = fakeCopilot([], { signedIn: false });
    const controller = new ChatController(request, { connect: () => copilot, bell: () => {} });
    const state = await controller.run();
    expect(state.phase).toBe('ended');
    expect(state.error).toMatch(/not signed in/);
    expect(copilot.stop).toHaveBeenCalled();
  });

  it('fails before anything happened when Copilot has no ACP mode', async () => {
    const copilot = fakeCopilot([], { acp: false });
    const controller = new ChatController(request, { connect: () => copilot, bell: () => {} });
    await expect(controller.run()).rejects.toThrow(AcpUnavailable);
  });
});

// ---- the screen ------------------------------------------------------------------------------------------------

const mocks = vi.hoisted(() => ({
  copilots: [] as ReturnType<typeof fakeCopilot>[],
  turns: [] as Array<(turn: Turn) => Promise<string>>,
  acp: true,
  runAgent: vi.fn(async () => 0),
}));

vi.mock('../src/acp/connection.js', async (original) => ({
  ...(await original<typeof import('../src/acp/connection.js')>()),
  spawnCopilotAcp: () => {
    const copilot = fakeCopilot(mocks.turns.splice(0), { acp: mocks.acp });
    mocks.copilots.push(copilot);
    return { connection: copilot.connection, child: { kill: copilot.stop }, stderr: () => '' };
  },
}));
vi.mock('../src/commands/agent.js', async (original) => {
  const actual = await original<typeof import('../src/commands/agent.js')>();
  return {
    ...actual,
    findCopilot: () => ({ command: 'copilot', args: [] }),
    runAgent: mocks.runAgent,
    agentChatRequest: (agent: keyof typeof actual.agents, { input }: { input: string }) => ({
      ...request,
      agent: actual.agents[agent].id,
      title: actual.agents[agent].title,
      firstPrompt: `${agent}: ${input}`,
    }),
  };
});
vi.mock('../src/commands/completion.js', async (original) => ({
  ...(await original<typeof import('../src/commands/completion.js')>()),
  listSpecs: () => [],
}));
vi.mock('../src/tui/app/runs.js', async (original) => ({
  ...(await original<typeof import('../src/tui/app/runs.js')>()),
  rememberedRun: () => undefined,
  lastRunLine: () => undefined,
}));

describe('chat screen', () => {
  let view: ReturnType<typeof renderApp> | undefined;
  beforeEach(() => {
    mocks.copilots.length = 0;
    mocks.acp = true;
    vi.spyOn(process.stdout, 'write').mockImplementation(() => true); // the bell
  });
  afterEach(() => {
    view?.instance.unmount();
    view = undefined;
    vi.restoreAllMocks();
  });

  it('chats with the agent, asks before changes and offers the next step', async () => {
    mocks.turns.push(planTurn);
    view = renderApp(
      { projects: [], candidates: [bank, shop] },
      { columns: 120, rows: 34, state: { scope: { project: 'shop' } } },
    );
    await settle();
    await view.press('l');
    expect(view.frame()).toContain('The chat with the agent runs here, with GitHub Copilot CLI.');
    await view.press(keys.enter);
    await settle(200);
    expect(view.store.get().route.id).toBe('chat');
    expect(view.store.get().busy).toBe('Plan tests – chat');
    let frame = view.frame();
    expect(frame).toMatch(/ You +─+/);
    expect(frame).toMatch(/ planner +─+/);
    expect(frame).toContain('  I look at the cart first.');
    expect(frame).toContain('✔ npx playwright-cli snapshot');
    expect(frame).toContain('▲ The agent wants to change: Write cart.md');
    // what the edit would change, before it is allowed
    expect(frame).toContain('projects/shop/qa/features/cart/plan.md  +2 -0');
    expect(frame).toContain('+ # Cart');
    expect(frame).toContain('+ - remove a product');
    expect(frame).toContain('[ Allow once ]');

    await view.press('y');
    await settle(100);
    frame = view.frame();
    expect(frame).toContain('✔ Edited projects/shop/qa/features/cart/plan.md');
    expect(frame).toContain('  The plan is ready.');
    expect(frame).toContain('Your answer to the agent – empty: done');

    await view.press('thanks', keys.enter);
    await settle(100);
    expect(view.frame()).toContain('  thanks');
    await view.press(keys.enter);
    await settle(100);
    frame = view.frame();
    expect(frame).toContain('Changed: projects/shop/qa/features/cart/plan.md');
    expect(frame).toContain('Continue in Copilot: copilot --resume=s1');
    expect(frame).toContain('Write the tests of projects/shop/qa/features/cart/plan.md');
    expect(view.store.get().busy).toBeUndefined();

    // the next step is a new chat with the generator
    await view.press(keys.enter);
    await settle(200);
    const route = view.store.get().route;
    expect(route.id === 'chat' && route.chat).toMatchObject({
      agent: 'generator',
      input: 'projects/shop/qa/features/cart/plan.md',
    });
    expect(view.frame()).toContain('  generator: projects/shop/qa/features/cart/plan.md');
  });

  it('hands over to Copilot CLI when it has no ACP mode', async () => {
    mocks.acp = false;
    view = renderApp(
      { projects: [], candidates: [bank, shop] },
      { columns: 120, rows: 34, state: { scope: { project: 'shop' } } },
    );
    await settle();
    await view.press('l', keys.enter, keys.enter);
    await settle(300);
    expect(mocks.runAgent).toHaveBeenCalledWith('planner', { project: shop, input: '' }, { handover: true });
    expect(view.store.get().route.id).toBe('agent');
  });
});
