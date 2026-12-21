import path from 'node:path';
import { PassThrough } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { isAutoApproved, loadAutoApproveRules } from '../src/acp/autoApprove.js';
import { AcpConnection, AcpError, METHOD_NOT_FOUND } from '../src/acp/connection.js';
import { AcpUnavailable, openAgentSession, type SessionEvents, type ToolCall } from '../src/acp/session.js';
import { nextSteps } from '../src/commands/agent.js';
import {
  ChatView,
  changedFiles,
  denyOption,
  formFields,
  permissionChoices,
  toolLabel,
} from '../src/ui/agentChat.js';

interface Wire {
  jsonrpc: string;
  id?: number | string;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
}

/** A fake agent on the other end of two streams: reads cova's messages, writes its own. */
function fakeAgent() {
  const toCova = new PassThrough();
  const fromCova = new PassThrough();
  const connection = new AcpConnection(toCova, fromCova);
  const received: Wire[] = [];
  const waiters: ((message: Wire) => void)[] = [];
  let buffer = '';
  fromCova.setEncoding('utf8');
  fromCova.on('data', (chunk: string) => {
    buffer += chunk;
    let newline: number;
    while ((newline = buffer.indexOf('\n')) >= 0) {
      const message = JSON.parse(buffer.slice(0, newline)) as Wire;
      buffer = buffer.slice(newline + 1);
      received.push(message);
      waiters.shift()?.(received[consumed++]!);
    }
  });
  let consumed = 0;
  /** The next message cova sent that the test has not looked at yet. */
  const next = (): Promise<Wire> =>
    consumed < received.length
      ? Promise.resolve(received[consumed++]!)
      : new Promise((resolve) => waiters.push(resolve));
  const send = (message: Omit<Wire, 'jsonrpc'>) =>
    toCova.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  /** Answers cova's requests by method; unknown methods get an empty result. */
  let served = 0;
  const serve = (answers: Record<string, (params: Record<string, unknown>) => unknown>) =>
    fromCova.on('data', () =>
      setImmediate(() => {
        for (const message of received.slice(served)) {
          served += 1;
          if (message.method && message.id !== undefined) {
            send({ id: message.id, result: answers[message.method]?.(message.params ?? {}) ?? {} });
          }
        }
      }),
    );
  return { connection, next, send, serve, received, toCova };
}

function recordingEvents(overrides: Partial<SessionEvents> = {}) {
  const log: string[] = [];
  const events: SessionEvents = {
    text: (chunk) => log.push(`text:${chunk}`),
    toolCall: (call) => log.push(`tool:${call.title}`),
    toolCallUpdate: (call) => log.push(`update:${call.status}`),
    permission: async () => 'allow_once',
    elicit: async () => ({ action: 'accept', content: { area: 'cart' } }),
    warn: (message) => log.push(`warn:${message}`),
    ...overrides,
  };
  return { events, log };
}

describe('AcpConnection', () => {
  it('sends requests as newline-delimited JSON-RPC and resolves their answers', async () => {
    const agent = fakeAgent();
    const answer = agent.connection.request('initialize', { protocolVersion: 1 });
    const sent = await agent.next();
    expect(sent).toEqual({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: 1 } });
    agent.send({ id: 1, result: { protocolVersion: 1 } });
    await expect(answer).resolves.toEqual({ protocolVersion: 1 });
  });

  it('rejects error answers with the method name', async () => {
    const agent = fakeAgent();
    const answer = agent.connection.request('session/new', {});
    await agent.next();
    agent.send({ id: 1, error: { code: -32000, message: 'not signed in' } });
    await expect(answer).rejects.toThrow(AcpError);
    await expect(answer).rejects.toThrow(/session\/new: not signed in/);
  });

  it('answers the agent with the handler result, and unknown methods with "method not found"', async () => {
    const agent = fakeAgent();
    agent.connection.handle('session/request_permission', () => ({ outcome: { outcome: 'selected' } }));
    agent.send({ id: 7, method: 'session/request_permission', params: {} });
    expect(await agent.next()).toEqual({
      jsonrpc: '2.0',
      id: 7,
      result: { outcome: { outcome: 'selected' } },
    });
    agent.send({ id: 'x', method: 'fs/read_text_file', params: {} });
    expect((await agent.next()).error?.code).toBe(METHOD_NOT_FOUND);
  });

  it('passes notifications on, ignores broken lines and handles split chunks', async () => {
    const agent = fakeAgent();
    const notes: string[] = [];
    agent.connection.onNotification((method) => notes.push(method));
    agent.toCova.write('not json\n{"jsonrpc":"2.0","method":"session/up');
    agent.toCova.write('date","params":{}}\n');
    await new Promise((resolve) => setImmediate(resolve));
    expect(notes).toEqual(['session/update']);
  });

  it('rejects open and later requests once closed', async () => {
    const agent = fakeAgent();
    const open = agent.connection.request('session/prompt', {});
    agent.connection.close(new Error('Copilot ended'));
    await expect(open).rejects.toThrow('Copilot ended');
    await expect(agent.connection.request('session/new')).rejects.toThrow('Copilot ended');
  });
});

describe('openAgentSession', () => {
  const agentOption = (current: string) => ({
    id: 'agent',
    currentValue: current,
    options: [{ value: '' }, { value: 'cova-explorer' }, { value: 'cova-planner' }],
  });

  it('opens a session and prompts it', async () => {
    const agent = fakeAgent();
    agent.serve({
      'session/new': () => ({ sessionId: 's1', configOptions: [agentOption('')] }),
      'session/prompt': () => ({ stopReason: 'end_turn' }),
    });
    const { events } = recordingEvents();
    const session = await openAgentSession(agent.connection, {
      agent: 'cova-explorer',
      cwd: '/repo',
      version: '1.0.0',
      events,
    });
    expect(session.sessionId).toBe('s1');
    expect(agent.received.map((message) => message.method).filter(Boolean)).toEqual([
      'initialize',
      'session/new',
      'session/set_config_option',
    ]);
    await expect(session.prompt('hello')).resolves.toBe('end_turn');
  });

  it('sends the capabilities cova needs', async () => {
    const agent = fakeAgent();
    const { events } = recordingEvents();
    const opened = openAgentSession(agent.connection, {
      agent: 'cova-explorer',
      cwd: '/repo',
      version: '1',
      events,
    });
    const initialize = await agent.next();
    expect(initialize.params).toMatchObject({
      clientInfo: { name: 'cova' },
      clientCapabilities: {
        elicitation: { form: {} },
        _meta: { 'github.com/copilot': { interactive: true } },
      },
    });
    agent.send({ id: initialize.id, result: { protocolVersion: 1 } });
    const created = await agent.next();
    expect(created).toMatchObject({ method: 'session/new', params: { cwd: '/repo', mcpServers: [] } });
    agent.send({ id: created.id, result: { sessionId: 's1', configOptions: [agentOption('')] } });
    const select = await agent.next();
    expect(select).toMatchObject({
      method: 'session/set_config_option',
      params: { sessionId: 's1', configId: 'agent', value: 'cova-explorer' },
    });
    agent.send({ id: select.id, result: {} });
    await expect(opened).resolves.toMatchObject({ sessionId: 's1' });
  });

  it('fails clearly for an unknown agent', async () => {
    const agent = fakeAgent();
    agent.serve({ 'session/new': () => ({ sessionId: 's1', configOptions: [agentOption('')] }) });
    const { events } = recordingEvents();
    await expect(
      openAgentSession(agent.connection, { agent: 'cova-hacker', cwd: '/repo', version: '1', events }),
    ).rejects.toThrow(/does not know the agent cova-hacker/);
  });

  it('reports a Copilot without ACP mode as unavailable', async () => {
    const agent = fakeAgent();
    const { events } = recordingEvents();
    await expect(
      openAgentSession(agent.connection, {
        agent: 'cova-explorer',
        cwd: '/repo',
        version: '1',
        events,
        initializeTimeoutMs: 20,
      }),
    ).rejects.toThrow(AcpUnavailable);
  });

  it('switches Autopilot back to the agent mode and warns', async () => {
    const agent = fakeAgent();
    const modeValues: unknown[] = [];
    agent.serve({
      'session/new': () => ({ sessionId: 's1', configOptions: [agentOption('cova-explorer')] }),
      'session/set_config_option': (params) => modeValues.push(params.value),
    });
    const { events, log } = recordingEvents();
    await openAgentSession(agent.connection, { agent: 'cova-explorer', cwd: '/repo', version: '1', events });
    agent.send({
      method: 'session/update',
      params: {
        sessionId: 's1',
        update: {
          sessionUpdate: 'config_option_update',
          configOptions: [
            {
              id: 'mode',
              currentValue: 'https://agentclientprotocol.com/protocol/session-modes#autopilot',
              options: [
                { value: 'https://agentclientprotocol.com/protocol/session-modes#agent' },
                { value: 'https://agentclientprotocol.com/protocol/session-modes#autopilot' },
              ],
            },
          ],
        },
      },
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(log.some((line) => line.startsWith('warn:Copilot switched to Autopilot'))).toBe(true);
    expect(modeValues).toEqual(['https://agentclientprotocol.com/protocol/session-modes#agent']);
  });

  it('routes text, tool calls, permissions and questions to the TUI', async () => {
    const agent = fakeAgent();
    agent.serve({
      'session/new': () => ({ sessionId: 's1', configOptions: [agentOption('cova-explorer')] }),
    });
    const { events, log } = recordingEvents({ permission: async () => 'reject_once' });
    await openAgentSession(agent.connection, { agent: 'cova-explorer', cwd: '/repo', version: '1', events });
    const update = (body: Record<string, unknown>) =>
      agent.send({ method: 'session/update', params: { sessionId: 's1', update: body } });
    update({ sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Hi' } });
    update({
      sessionUpdate: 'tool_call',
      toolCallId: 't1',
      title: 'npx playwright-cli snapshot',
      status: 'pending',
    });
    update({ sessionUpdate: 'tool_call_update', toolCallId: 't1', status: 'completed' });
    agent.send({
      method: 'session/update',
      params: {
        sessionId: 'other',
        update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'not mine' } },
      },
    });
    await new Promise((resolve) => setImmediate(resolve));
    expect(log).toEqual(['text:Hi', 'tool:npx playwright-cli snapshot', 'update:completed']);

    agent.send({ id: 101, method: 'session/request_permission', params: { toolCall: {}, options: [] } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    agent.send({ id: 102, method: 'elicitation/create', params: { mode: 'form', message: 'Which area?' } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    const answers = agent.received.filter((message) => message.id === 101 || message.id === 102);
    expect(answers.map((message) => message.result)).toEqual([
      { outcome: { outcome: 'selected', optionId: 'reject_once' } },
      { action: 'accept', content: { area: 'cart' } },
    ]);
  });
});

describe('chat helpers', () => {
  const options = [
    { optionId: 'allow_once', kind: 'allow_once', name: 'Allow once' },
    { optionId: 'allow_always', kind: 'allow_always', name: 'Always allow' },
    { optionId: 'reject_once', kind: 'reject_once', name: 'Deny' },
  ];

  it('never offers "always allow"', () => {
    expect(permissionChoices(options)).toEqual([
      { value: 'allow_once', label: 'Allow once' },
      { value: 'reject_once', label: 'Deny' },
    ]);
    expect(denyOption(options)).toBe('reject_once');
  });

  it('turns a form schema into prompts', () => {
    expect(
      formFields({
        sessionId: 's',
        mode: 'form',
        message: 'Which area?',
        requestedSchema: {
          properties: { area: { type: 'string', title: 'Area', description: 'e.g. cart' } },
        },
      }),
    ).toEqual([
      {
        name: 'area',
        kind: 'text',
        message: 'Which area?',
        hint: 'e.g. cart',
        options: undefined,
        initial: undefined,
        required: false,
      },
    ]);
    const fields = formFields({
      sessionId: 's',
      mode: 'form',
      message: 'Details',
      requestedSchema: {
        properties: {
          stage: { type: 'string', enum: ['int', 'abn'] },
          headed: { type: 'boolean', default: true },
          count: { type: 'integer' },
        },
        required: ['stage'],
      },
    });
    expect(fields.map((field) => [field.name, field.kind, field.required])).toEqual([
      ['stage', 'select', true],
      ['headed', 'confirm', false],
      ['count', 'number', false],
    ]);
  });

  it('lists the files the agent changed, from the repository root', () => {
    const calls: ToolCall[] = [
      {
        toolCallId: '1',
        kind: 'edit',
        status: 'completed',
        locations: [{ path: '/repo/projects/shop/qa/features/x/plan.md' }],
      },
      { toolCallId: '2', kind: 'edit', status: 'failed', locations: [{ path: '/repo/a.ts' }] },
      { toolCallId: '3', kind: 'execute', status: 'completed', locations: [{ path: '/repo/b.ts' }] },
    ];
    expect(changedFiles(calls, '/repo')).toEqual(['projects/shop/qa/features/x/plan.md']);
  });

  it('cuts long tool titles to the terminal width', () => {
    expect(toolLabel({ title: 'npx  playwright-cli\nsnapshot' }, 100)).toBe('npx playwright-cli snapshot');
    expect(toolLabel({ title: 'x'.repeat(200) }, 40)).toHaveLength(30);
  });
});

describe('nextSteps', () => {
  const project = { name: 'shop', root: '/repo/projects/shop' };

  it('offers plan after a report, write after a plan and run after specs', () => {
    expect(nextSteps('explorer', ['projects/shop/qa/sessions/2026-12-14-cart/report.md'], project)).toEqual([
      {
        label: 'Plan regression tests from projects/shop/qa/sessions/2026-12-14-cart/report.md',
        agent: 'planner',
        input: 'projects/shop/qa/sessions/2026-12-14-cart/report.md',
      },
    ]);
    expect(nextSteps('planner', ['projects/shop/qa/features/cart/plan.md'], project)).toMatchObject([
      { agent: 'generator', input: 'projects/shop/qa/features/cart/plan.md' },
    ]);
    expect(
      nextSteps(
        'generator',
        ['projects/shop/spec/web/cart.spec.ts', 'projects/shop/src/screenplay/cart/tasks.ts'],
        project,
      ),
    ).toEqual([{ label: 'Run spec/web/cart.spec.ts', run: ['spec/web/cart.spec.ts'] }]);
  });

  it('offers nothing when nothing fitting changed', () => {
    expect(nextSteps('reviewer', ['projects/shop/spec/web/cart.spec.ts'], project)).toEqual([]);
    expect(nextSteps('planner', ['projects/other/qa/features/x/plan.md'], project)).toEqual([]);
    expect(
      nextSteps('planner', ['projects/shop/qa/README.md', 'projects/shop/qa/features/x/notes.md'], project),
    ).toEqual([]);
    expect(
      nextSteps('explorer', ['projects/shop/qa/sessions/2026-12-14-cart/assets/1-qty.png'], project),
    ).toEqual([]);
  });
});

describe('auto-approve', () => {
  // the repository's own rules, so cova and VS Code stay the same
  const rules = loadAutoApproveRules(path.resolve(__dirname, '../../..'));

  it('reads the exploration commands from .vscode/settings.json', () => {
    expect(rules.length).toBeGreaterThan(0);
  });

  // cova browser checks every command itself (ai level of the environment), so it may run without a click
  it.each([
    'npx cova browser snapshot --depth=8',
    'npx cova browser screenshot --filename=target/playwright-cli/explore/login-mobile.png',
    'npx cova browser close; npx cova browser -s=repro open https://www.saucedemo.com',
    'npx cova browser -s=repro click e15',
    'npx cova browser fill e11 standard_user',
    'npx cova browser attr e15 data-test',
    'npx cova list --stages -p saucedemo --json',
  ])('allows %s', (command) => {
    expect(isAutoApproved(command, rules)).toBe(true);
  });

  it.each([
    // a confirmed interaction on an "ask" stage: a person clicks for it
    'npx cova browser click e15 --confirmed',
    'npx cova browser --confirmed click e15',
    'npx cova browser -s=repro snapshot; npx cova browser fill e11 x --confirmed',
    // playwright-cli directly bypasses the guard rails
    'npx playwright-cli snapshot',
    'npx playwright-cli -s=repro click e15',
    'npx playwright-cli eval "el => el.id" e15',
    'npx cova browser snapshot > out.yml',
    'npx cova browser snapshot && rm -rf target',
    'npx cova browser open $(cat url.txt)',
    'npx cova run -p saucedemo',
    'npm run lint',
  ])('asks for %s', (command) => {
    expect(isAutoApproved(command, rules)).toBe(false);
  });

  it('asks for everything without settings', () => {
    expect(loadAutoApproveRules(path.join(__dirname, 'no-such-repo'))).toEqual([]);
    expect(isAutoApproved('npx playwright-cli snapshot', [])).toBe(false);
  });
});

describe('ChatView', () => {
  /** Just enough of @clack/prompts to watch what the view does. */
  function fakePrompts() {
    const shown: string[] = [];
    const prompts = {
      shown,
      spinner: () => ({ start() {}, message() {}, stop() {}, clear() {}, isCancelled: false }),
      log: { message: (text: string) => shown.push(`log:${text}`), warn: () => {}, info: () => {} },
      select: async ({ message }: { message: string }) => (shown.push(`select:${message}`), 'reject_once'),
      isCancel: () => false,
    };
    return prompts;
  }
  const options = [
    { optionId: 'allow_once', kind: 'allow_once', name: 'Allow once' },
    { optionId: 'reject_once', kind: 'reject_once', name: 'Deny' },
  ];
  const request = (command: string) => ({
    sessionId: 's',
    toolCall: { toolCallId: 't', kind: 'execute', title: command, rawInput: { command } },
    options,
  });

  it('allows exploration commands without asking and asks (with the bell) for the rest', async () => {
    const p = fakePrompts();
    let bells = 0;
    const view = new ChatView(p as never, () => {}, {
      autoApprove: [/^npx playwright-cli snapshot\b/],
      bell: () => (bells += 1),
    });
    await expect(view.permission(request('npx playwright-cli snapshot'))).resolves.toBe('allow_once');
    expect(p.shown).toEqual([]);
    await expect(view.permission(request('npx playwright-cli fill e1 x'))).resolves.toBe('reject_once');
    expect(p.shown).toEqual([expect.stringContaining('npx playwright-cli fill e1 x')]);
    expect(bells).toBe(1);
  });

  it('shows the file of an edit instead of "apply_patch"', () => {
    const p = fakePrompts();
    const view = new ChatView(p as never, () => {}, { root: path.resolve('/repo') });
    view.toolCall({ toolCallId: 'e', kind: 'edit', title: 'apply_patch', status: 'pending' });
    view.toolCallUpdate({
      toolCallId: 'e',
      status: 'completed',
      content: [
        { type: 'diff', path: path.resolve('/repo/projects/shop/qa/sessions/2026-12-14-login/report.md') },
      ],
    });
    expect(p.shown.join()).toContain('Edited projects/shop/qa/sessions/2026-12-14-login/report.md');
    expect(changedFiles(view.calls.values(), path.resolve('/repo'))).toEqual([
      'projects/shop/qa/sessions/2026-12-14-login/report.md',
    ]);
  });
});
