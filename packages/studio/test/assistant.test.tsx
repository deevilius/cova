import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ChatState } from '../src/api';
import { App } from '../src/App';
import { blocks, inline, Markdown } from '../src/components/Markdown';

const agents = [
  {
    name: 'planner',
    shortcut: 'plan',
    title: 'Plan tests',
    hint: 'story → plan',
    group: 'automation',
    ask: 'User story',
    project: true,
  },
  {
    name: 'reviewer',
    shortcut: 'review',
    title: 'Review test changes',
    hint: 'read-only',
    group: 'automation',
    project: false,
  },
  {
    name: 'explorer',
    shortcut: 'explore',
    title: 'Explore the app',
    hint: 'bugs',
    group: 'analysis',
    project: true,
  },
  {
    name: 'analyst',
    shortcut: 'check',
    title: 'Check a requirement',
    hint: 'review',
    group: 'analysis',
    project: true,
  },
];

const tool = (id: string, extra: Record<string, unknown> = {}) => ({
  id,
  title: 'npm test',
  kind: 'execute',
  status: 'completed',
  command: 'npm test',
  files: [],
  diffs: [],
  ...extra,
});

const openChat: ChatState = {
  id: 1,
  agent: 'generator',
  title: 'Write tests',
  project: 'saucedemo',
  status: 'waiting',
  sessionId: 's-1',
  audit: 'target/ai-audit/x.jsonl',
  items: [
    { id: 1, kind: 'user', text: 'Write the cart test' },
    { id: 2, kind: 'agent', text: 'I will write **two** tests:\n\n1. add\n2. remove' },
    { id: 3, kind: 'tool', tool: tool('t1') as never },
    { id: 4, kind: 'warning', text: 'Guard rail: refused' },
    {
      id: 5,
      kind: 'permission',
      tool: tool('t2', {
        title: 'Edit cart.spec.ts',
        kind: 'edit',
        command: undefined,
        status: 'pending',
        files: ['projects/saucedemo/spec/web/cart.spec.ts'],
        diffs: [
          { path: 'projects/saucedemo/spec/web/cart.spec.ts', oldText: 'old line', newText: 'new line' },
        ],
      }) as never,
      choices: [
        { value: 'yes', label: 'Allow once' },
        { value: 'no', label: 'Deny' },
      ],
    },
    {
      id: 6,
      kind: 'question',
      message: 'A few details',
      fields: [
        {
          name: 'browser',
          kind: 'select',
          message: 'Browser',
          options: ['chromium', 'firefox'],
          required: true,
        },
        { name: 'headed', kind: 'confirm', message: 'Headed?', required: false },
        { name: 'count', kind: 'number', message: 'How many?', hint: 'tests', required: false },
        { name: 'name', kind: 'text', message: 'Name', required: true, initial: 'cart' },
      ],
    },
  ],
};

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Call = { url: string; method: string; body?: Record<string, unknown> };

function mockApi(chat: ChatState | null, routes: Record<string, (call: Call) => Response> = {}) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const call: Call = { url, method, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) };
      calls.push(call);
      const key = `${method} ${url.split('?')[0]}`;
      if (routes[key]) {
        return routes[key](call);
      }
      switch (key) {
        case 'GET /api/session':
          return answer(200, {
            version: '0.5.0',
            workspace: 'cova',
            root: 'C:\\cova',
            projects: [{ name: 'saucedemo' }],
            last: { project: 'saucedemo' },
          });
        case 'GET /api/projects/saucedemo/stages':
          return answer(200, {
            stages: [
              {
                project: 'saucedemo',
                name: 'local',
                default: true,
                baseUrl: 'https://x/',
                apiUrl: 'https://x/',
                roles: [],
                onlyTags: [],
                excludeTags: [],
                production: false,
                ai: 'auto',
                placeholder: false,
              },
            ],
          });
        case 'GET /api/agents':
          return answer(200, agents);
        case 'GET /api/chat':
          return answer(200, { chat });
        case 'GET /api/task':
          return answer(200, { dashboard: { runs: [], log: [], partial: '', finished: false } });
        case 'POST /api/chat':
          return answer(202, { ...openChat, status: 'starting', items: [] });
        case 'POST /api/projects/saucedemo/runs':
          return answer(202, {
            id: 1,
            kind: 'run',
            title: 'Run',
            project: 'saucedemo',
            status: 'running',
            startedAt: 1,
          });
        default:
          return method === 'POST' ? answer(202, {}) : answer(200, []);
      }
    }),
  );
  return calls;
}

class FakeEventSource {
  static last: FakeEventSource | undefined;
  private listeners: Array<[string, (event: MessageEvent<string>) => void]> = [];
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.push([type, listener]);
  }
  close() {}
  push(type: string, data: unknown) {
    for (const [forType, listener] of this.listeners) {
      if (forType === type) {
        listener(new MessageEvent(type, { data: JSON.stringify(data) }));
      }
    }
  }
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/ai');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('AI assistant', () => {
  it('shows test analysis and test automation apart', async () => {
    mockApi(null);
    render(<App />);
    const analysis = await screen.findByRole('radiogroup', { name: 'Test analysis & manual testing' });
    const automation = screen.getByRole('radiogroup', { name: 'Test automation' });
    await waitFor(() => expect(within(automation).getByRole('radio', { name: /Plan tests/ })).toBeTruthy());
    expect(within(analysis).getByRole('radio', { name: /Generate test cases/ })).toBeTruthy();
    expect(within(analysis).queryByRole('radio', { name: /Plan tests/ })).toBeNull();
    expect(within(analysis).queryByRole('radio', { name: /Review test changes/ })).toBeNull();
    expect(within(automation).getByRole('radio', { name: /Review test changes/ })).toBeTruthy();
    expect(within(automation).queryByRole('radio', { name: /Generate test cases/ })).toBeNull();
    // requirement analysis, then the test cases, then exploration
    expect(
      within(analysis)
        .getAllByRole('radio')
        .map((radio) => radio.querySelector('strong')!.textContent),
    ).toEqual(['Check a requirement', 'Generate test cases', 'Explore the app']);
  });

  it('asks for Gherkin only with the library cases', async () => {
    const calls = mockApi(null);
    render(<App />);
    fireEvent.click(await screen.findByRole('radio', { name: /Plan tests/ }));
    expect(screen.queryByRole('checkbox', { name: /Gherkin/ })).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /Generate test cases/ }));
    fireEvent.change(screen.getByLabelText(/Jira ticket, Confluence page/), { target: { value: 'SHOP-42' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Also write Gherkin scenarios/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1));
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({
      agent: 'plan',
      project: 'saucedemo',
      input: 'SHOP-42',
      libraryCases: true,
      gherkin: true,
    });
  });

  it('picks an agent and starts a chat on the project', async () => {
    const calls = mockApi(null);
    render(<App />);
    fireEvent.click(await screen.findByRole('radio', { name: /Plan tests/ }));
    fireEvent.change(screen.getByLabelText('User story'), { target: { value: 'As a customer …' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() =>
      expect(calls.find((call) => call.url === '/api/chat' && call.method === 'POST')).toBeTruthy(),
    );
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({
      agent: 'plan',
      project: 'saucedemo',
      input: 'As a customer …',
    });
  });

  it('generates library cases with the planner, and the reviewer needs no project', async () => {
    const calls = mockApi(null, {
      'POST /api/chat': (call) =>
        call.body?.agent === 'review'
          ? answer(503, { error: 'GitHub Copilot CLI not found.' })
          : answer(202, openChat),
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('radio', { name: /Generate test cases/ }));
    fireEvent.change(screen.getByLabelText(/Jira ticket, Confluence page/), { target: { value: 'SHOP-42' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(calls.filter((call) => call.method === 'POST')).toHaveLength(1));
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({
      agent: 'plan',
      project: 'saucedemo',
      input: 'SHOP-42',
      libraryCases: true,
    });

    fireEvent.click(screen.getByRole('radio', { name: /Review test changes/ }));
    fireEvent.change(screen.getByRole('textbox'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByText('GitHub Copilot CLI not found.')).toBeTruthy();
    expect(calls.filter((call) => call.method === 'POST').at(-1)!.body).toEqual({ agent: 'review' });
  });

  it('shows the conversation, asks for approval and answers questions', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const calls = mockApi(openChat, {
      'POST /api/chat/answers': (call) =>
        call.body?.value === 'no'
          ? answer(404, { error: 'Nothing waits for this answer (any more).' })
          : answer(202, {}),
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Write tests' })).toBeTruthy();
    expect(screen.getAllByText('The agent waits for you').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: 'Agent waits' })).toBeTruthy();
    expect(screen.getByText('two').tagName).toBe('STRONG');
    expect(screen.getByText('Guard rail: refused')).toBeTruthy();

    const approval = screen.getByRole('group', { name: 'Approval' });
    expect(within(approval).getByText(/The agent wants to change: Edit cart.spec.ts/)).toBeTruthy();
    expect(within(approval).getByText('old line')).toBeTruthy();
    expect(within(approval).getByText('new line')).toBeTruthy();
    fireEvent.click(within(approval).getByRole('button', { name: 'Deny' }));
    expect(await screen.findByText('Nothing waits for this answer (any more).')).toBeTruthy();
    fireEvent.click(within(approval).getByRole('button', { name: 'Allow once' }));
    await waitFor(() =>
      expect(calls.filter((call) => call.url === '/api/chat/answers').at(-1)!.body).toEqual({
        item: 5,
        value: 'yes',
      }),
    );

    const question = screen.getByRole('form', { name: 'Question' });
    fireEvent.change(within(question).getByRole('combobox'), { target: { value: 'firefox' } });
    fireEvent.click(within(question).getByRole('checkbox'));
    fireEvent.change(within(question).getByRole('spinbutton'), { target: { value: '2' } });
    fireEvent.click(within(question).getByRole('button', { name: 'Answer' }));
    await waitFor(() =>
      expect(calls.filter((call) => call.url === '/api/chat/answers').at(-1)!.body).toEqual({
        item: 6,
        content: { browser: 'firefox', headed: true, count: 2, name: 'cart' },
      }),
    );

    // the agent finished its turn: the composer opens
    act(() =>
      FakeEventSource.last!.push('chat', {
        ...openChat,
        status: 'idle',
        items: openChat.items.map((item) =>
          item.kind === 'permission'
            ? { ...item, answer: 'Allow once' }
            : item.kind === 'question'
              ? { ...item, answer: 'declined' }
              : item,
        ),
      }),
    );
    expect(await screen.findByText('Your turn')).toBeTruthy();
    expect(screen.getByText('Declined')).toBeTruthy();
    const composer = screen.getByLabelText('Your message to the agent');
    fireEvent.change(composer, { target: { value: 'Also the checkout' } });
    fireEvent.keyDown(composer, { key: 'Enter', shiftKey: true });
    expect(calls.some((call) => call.url === '/api/chat/messages')).toBe(false);
    fireEvent.keyDown(composer, { key: 'Enter' });
    await waitFor(() =>
      expect(calls.find((call) => call.url === '/api/chat/messages')!.body).toEqual({
        text: 'Also the checkout',
      }),
    );

    act(() => FakeEventSource.last!.push('chat', { ...openChat, status: 'working', items: [] }));
    fireEvent.click(await screen.findByRole('button', { name: 'Stop' }));
    fireEvent.click(screen.getByRole('button', { name: 'End session' }));
    await waitFor(() => expect(calls.some((call) => call.url === '/api/chat/cancel')).toBe(true));
    await waitFor(() => expect(calls.some((call) => call.url === '/api/chat/end')).toBe(true));
  });

  it('declines a question', async () => {
    const calls = mockApi(openChat);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Decline' }));
    await waitFor(() =>
      expect(calls.find((call) => call.url === '/api/chat/answers')!.body).toEqual({
        item: 6,
        decline: true,
      }),
    );
  });

  it('sums an ended session up and offers the next step', async () => {
    const ended: ChatState = {
      ...openChat,
      status: 'ended',
      items: [],
      changedFiles: ['projects/saucedemo/spec/web/cart.spec.ts'],
      next: [{ label: 'Run spec/web/cart.spec.ts', run: ['spec/web/cart.spec.ts'] }],
    };
    const calls = mockApi(ended);
    render(<App />);
    expect(await screen.findByText('Changed files')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'projects/saucedemo/spec/web/cart.spec.ts' }).getAttribute('href'),
    ).toBe('vscode://file/C:/cova/projects/saucedemo/spec/web/cart.spec.ts');
    expect(screen.getByText('copilot --resume=s-1')).toBeTruthy();
    expect(screen.getByText('target/ai-audit/x.jsonl')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Run spec/web/cart.spec.ts' }));
    await waitFor(() =>
      expect(calls.find((call) => call.url.endsWith('/runs'))!.body).toEqual({
        stage: 'local',
        targets: ['spec/web/cart.spec.ts'],
      }),
    );
  });

  it('starts the next agent of a step with its input', async () => {
    mockApi({
      ...openChat,
      status: 'ended',
      items: [],
      changedFiles: [],
      next: [{ label: 'Write the tests of plan.md', agent: 'generator', input: 'plan.md' }],
    });
    render(<App />);
    expect(await screen.findByText('No files changed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Write the tests of plan.md' }));
    expect(((await screen.findByRole('textbox')) as HTMLTextAreaElement).value).toBe('plan.md');
    cleanup();

    mockApi({ ...openChat, status: 'failed', error: 'Copilot ended', items: [] });
    render(<App />);
    expect(await screen.findByText('Copilot ended')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'New chat' }));
    expect(await screen.findByRole('heading', { name: 'Agents' })).toBeTruthy();
  });
});

describe('Markdown', () => {
  it('splits headings, code, lists and paragraphs', () => {
    expect(blocks('# Title\n\ntext\nmore\n\n- a\n- b\n1. one\n```\ncode\n```')).toEqual([
      { kind: 'heading', level: 1, text: 'Title' },
      { kind: 'paragraph', text: 'text\nmore' },
      { kind: 'list', ordered: false, items: ['a', 'b'] },
      { kind: 'list', ordered: true, items: ['one'] },
      { kind: 'code', text: 'code' },
    ]);
  });

  it('renders inline markup as elements, never as HTML', () => {
    render(
      <Markdown
        text={'See [docs](https://example.com) and [file](./x.md), `code` <img src=x onerror=alert(1)>'}
      />,
    );
    expect(screen.getByRole('link', { name: 'docs' }).getAttribute('rel')).toContain('noopener');
    expect(screen.getByText('file').tagName).toBe('CODE');
    expect(document.querySelector('img')).toBeNull();
    expect(inline('plain')).toEqual(['plain']);
  });
});
