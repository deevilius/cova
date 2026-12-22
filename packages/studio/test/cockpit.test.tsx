import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { editorLink, type TaskSnapshot } from '../src/api';
import { App } from '../src/App';
import { navigate } from '../src/routes';
import { commandFor, tests as testCount } from '../src/screens/Run';
import { groupTests } from '../src/screens/Tests';

const stage = (name: string, production = false) => ({
  project: 'saucedemo',
  name,
  default: name === 'local',
  baseUrl: 'https://www.saucedemo.com/',
  apiUrl: 'https://www.saucedemo.com/',
  roles: [],
  onlyTags: [],
  excludeTags: [],
  production,
  ai: 'auto',
  placeholder: false,
});

const testCases = [
  {
    file: 'web/cart.spec.ts',
    line: 9,
    title: 'Cart › adds a product',
    tags: ['@smoke'],
    projects: ['local-chromium'],
  },
  {
    file: 'web/cart.spec.ts',
    line: 20,
    title: 'Cart › removes a product',
    tags: [],
    projects: ['local-chromium'],
  },
  {
    file: 'api/login.spec.ts',
    line: 4,
    title: 'Login › API',
    tags: ['@smoke', '@api'],
    projects: ['local-api'],
  },
];

const overview = {
  project: 'saucedemo',
  root: 'C:\\dev\\cova\\projects\\saucedemo',
  browsers: ['chromium', 'firefox'],
  tags: [
    { tag: '@smoke', count: 2 },
    { tag: '@api', count: 1 },
  ],
  domains: [{ name: 'trading', title: 'Trading', count: 2 }],
  tests: testCases,
};

const task = {
  id: 1,
  kind: 'run' as const,
  title: 'Run saucedemo · local',
  project: 'saucedemo',
  stage: 'local',
  command: 'cova run -p saucedemo --stage local',
  status: 'running' as const,
  startedAt: 1000,
};

const liveSnapshot: TaskSnapshot = {
  task,
  dashboard: {
    runs: [
      {
        project: 'saucedemo',
        stage: 'local',
        status: 'running',
        startedAt: 1000,
        total: 3,
        lanes: [
          { name: 'local-chromium', total: 2, passed: 1, failed: 1, flaky: 0, skipped: 0 },
          { name: 'local-firefox', total: 1, passed: 0, failed: 0, flaky: 0, skipped: 0 },
        ],
        running: [
          {
            id: 't1',
            title: 'removes a product',
            location: 'web/cart.spec.ts:20',
            project: 'local-firefox',
            retry: 1,
            startedAt: 1,
          },
        ],
        failures: [
          {
            title: 'adds a product',
            location: 'web/cart.spec.ts:9',
            project: 'local-chromium',
            error: 'boom',
          },
        ],
        retries: 1,
      },
    ],
    log: ['Running 3 tests using 2 workers'],
    partial: '  ✓ 1',
    finished: false,
  },
};

const run = {
  project: 'saucedemo',
  stage: 'local',
  finished: Date.now() - 60_000,
  summary: {
    passed: 1,
    failed: 1,
    flaky: 0,
    skipped: 0,
    duration: 3000,
    projects: { 'local-chromium': { passed: 1, failed: 1, flaky: 0, skipped: 0 } },
    failures: [
      {
        title: 'adds a product',
        location: 'web/cart.spec.ts:9',
        project: 'local-chromium',
        error: 'boom',
        trace: 'local/cart/trace.zip',
        verdict: { kind: 'unclear', reason: 'Read the trace.' },
      },
    ],
    flakes: [],
  },
  reports: { serenity: true, playwright: true },
  history: [
    { finished: 1, duration: 1, passed: 2, failed: 0, flaky: 0, skipped: 0 },
    { finished: 2, duration: 1, passed: 1, failed: 0, flaky: 1, skipped: 0 },
    { finished: 3, duration: 1, passed: 1, failed: 1, flaky: 0, skipped: 0 },
  ],
};

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Call = { url: string; method: string; body?: Record<string, unknown> };

/** A fake API; `routes` answers by "METHOD url" (url without query) before the defaults. */
function mockApi(routes: Record<string, (call: Call) => Response> = {}) {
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
            root: '/cova',
            projects: [{ name: 'saucedemo' }, { name: 'other' }],
            last: { project: 'saucedemo', stage: 'local', browsers: 'chromium', tags: ['@smoke', '@gone'] },
          });
        case 'GET /api/projects/saucedemo/stages':
          return answer(200, { stages: [stage('local'), stage('prod', true)] });
        case 'GET /api/projects/saucedemo/overview':
          return answer(200, overview);
        case 'GET /api/projects/saucedemo/preview':
          return answer(200, [
            {
              project: 'saucedemo',
              stage: 'local',
              production: false,
              browsers: ['chromium'],
              tests: 2,
              runs: 2,
            },
          ]);
        case 'GET /api/task':
          return answer(200, { dashboard: { runs: [], log: [], partial: '', finished: false } });
        case 'GET /api/results':
          return answer(200, [run]);
        case 'POST /api/projects/saucedemo/runs':
        case 'POST /api/projects/saucedemo/debug':
          return answer(202, task);
        default:
          return answer(404, { error: `no fake for ${key}` });
      }
    }),
  );
  return calls;
}

/** A fake event stream the test pushes `task` events into. */
class FakeEventSource {
  static last: FakeEventSource | undefined;
  private listeners: Array<[string, (event: MessageEvent<string>) => void]> = [];
  closed = false;
  constructor(readonly url: string) {
    FakeEventSource.last = this;
  }
  addEventListener(type: string, listener: (event: MessageEvent<string>) => void) {
    this.listeners.push([type, listener]);
  }
  close() {
    this.closed = true;
  }
  push(data: unknown, type = 'task') {
    for (const [forType, listener] of this.listeners) {
      if (forType === type) {
        listener(new MessageEvent(type, { data: JSON.stringify(data) }));
      }
    }
  }
}

function open(path: string) {
  window.history.replaceState(null, '', path);
  return render(<App />);
}

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  FakeEventSource.last = undefined;
});

describe('run screen', () => {
  it('shows browsers, tags, the preview and the command line, and starts a run', async () => {
    const calls = mockApi();
    open('/run');
    const chromium = await screen.findByRole('checkbox', { name: 'chromium' });
    await waitFor(() => expect((chromium as HTMLInputElement).checked).toBe(true));
    expect((screen.getByRole('checkbox', { name: 'firefox' }) as HTMLInputElement).checked).toBe(false);
    // @gone is not a tag of the project any more
    expect((screen.getByRole('checkbox', { name: /@smoke/ }) as HTMLInputElement).checked).toBe(true);
    expect(
      await screen.findByText('cova run -p saucedemo --stage local --browsers chromium --tag @smoke'),
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('checkbox', { name: 'firefox' }));
    fireEvent.click(screen.getByRole('checkbox', { name: /Only the tests that failed/ }));
    await waitFor(() =>
      expect(calls.some((call) => call.url.includes('browsers=chromium%2Cfirefox'))).toBe(true),
    );
    fireEvent.click(await screen.findByRole('button', { name: 'Start 2 tests' }));
    await waitFor(() => expect(calls.find((call) => call.method === 'POST')).toBeTruthy());
    expect(calls.find((call) => call.method === 'POST')!.body).toEqual({
      stage: 'local',
      browsers: ['chromium', 'firefox'],
      tags: ['@smoke'],
      lastFailed: true,
    });
  });

  it('runs only the chosen domains', async () => {
    const calls = mockApi();
    open('/run');
    fireEvent.click(await screen.findByRole('checkbox', { name: /Trading/ }));
    expect(await screen.findByText(/--domain trading/)).toBeTruthy();
    await waitFor(() => expect(calls.some((call) => call.url.includes('domains=trading'))).toBe(true));
    fireEvent.click(await screen.findByRole('button', { name: 'Start 2 tests' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST')?.body).toMatchObject({ domains: ['trading'] }),
    );
  });

  it('asks to type the name of a production stage, then sends it along', async () => {
    let posts = 0;
    const calls = mockApi({
      'POST /api/projects/saucedemo/runs': (call) => {
        posts++;
        return call.body?.confirm === 'prod'
          ? answer(202, { ...task, stage: 'prod' })
          : answer(409, { error: 'confirm', production: 'prod' });
      },
    });
    window.localStorage.setItem(
      'cova-studio:selection',
      JSON.stringify({ project: 'saucedemo', stage: 'prod' }),
    );
    open('/run');
    fireEvent.click(await screen.findByRole('button', { name: /^Start/ }));
    const dialog = await screen.findByRole('alertdialog');
    const confirm = within(dialog).getByRole('button', { name: 'Start on prod' }) as HTMLButtonElement;
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'pro' } });
    expect(confirm.disabled).toBe(true);
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'prod' } });
    fireEvent.click(confirm);
    await waitFor(() => expect(posts).toBe(2));
    expect(calls.filter((call) => call.method === 'POST').at(-1)!.body).toMatchObject({ confirm: 'prod' });
    expect(screen.queryByRole('alertdialog')).toBeNull();
  });

  it('cancels the production dialog with Escape', async () => {
    mockApi({
      'POST /api/projects/saucedemo/runs': () => answer(409, { error: 'confirm', production: 'prod' }),
    });
    window.localStorage.setItem(
      'cova-studio:selection',
      JSON.stringify({ project: 'saucedemo', stage: 'prod' }),
    );
    open('/run');
    fireEvent.click(await screen.findByRole('button', { name: /^Start/ }));
    fireEvent.keyDown(within(await screen.findByRole('alertdialog')).getByRole('textbox'), { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('shows why a start failed', async () => {
    mockApi({
      'POST /api/projects/saucedemo/runs': () => answer(409, { error: '"Run x" is still running.' }),
    });
    open('/run');
    fireEvent.click(await screen.findByRole('button', { name: 'Start 2 tests' }));
    expect(await screen.findByText('"Run x" is still running.')).toBeTruthy();
  });

  it('follows the running task live and stops it', async () => {
    vi.stubGlobal('EventSource', FakeEventSource);
    const calls = mockApi({ 'POST /api/task/stop': () => answer(202, { stopped: true }) });
    open('/run');
    await screen.findByRole('checkbox', { name: 'chromium' });
    act(() => FakeEventSource.last!.push(liveSnapshot));

    expect(await screen.findByRole('heading', { name: 'Run saucedemo · local' })).toBeTruthy();
    expect(screen.getByText('A task is running')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Run saucedemo · local/ })).toBeTruthy();
    expect(screen.getByText('2/3 tests · 1 retries')).toBeTruthy();
    expect(screen.getByText(/retry 1/)).toBeTruthy();
    expect(screen.getByText('boom')).toBeTruthy();
    expect(screen.getByLabelText('Playwright output').textContent).toContain('Running 3 tests');

    fireEvent.click(screen.getByRole('button', { name: 'Stop' }));
    await waitFor(() => expect(calls.some((call) => call.url === '/api/task/stop')).toBe(true));

    act(() =>
      FakeEventSource.last!.push({
        ...liveSnapshot,
        task: { ...task, status: 'done', endedAt: 4000, exitCode: 1 },
      }),
    );
    expect(await screen.findByText('finished')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Re-run failed' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST' && call.url.endsWith('/runs'))?.body).toEqual({
        stage: 'local',
        lastFailed: true,
      }),
    );
  });
});

describe('test explorer', () => {
  it('groups tests by file, filters them and runs, debugs or opens one', async () => {
    const calls = mockApi();
    open('/tests');
    expect(await screen.findByText('3 tests in 2 files')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Open Cart › adds a product in VS Code' }).getAttribute('href'),
    ).toBe('vscode://file/C:/dev/cova/projects/saucedemo/spec/web/cart.spec.ts:9');

    fireEvent.click(screen.getByRole('button', { name: 'Debug Cart › adds a product' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('/debug'))).toBe(true));
    expect(calls.find((call) => call.url.endsWith('/debug'))!.body).toEqual({
      stage: 'local',
      target: 'spec/web/cart.spec.ts:9',
    });
    expect(window.location.pathname).toBe('/run');
    act(() => navigate('/tests'));
    await screen.findByText('3 tests in 2 files');

    fireEvent.change(screen.getByLabelText('Filter by tag'), { target: { value: '@api' } });
    expect(await screen.findByText('1 test in 1 file')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter by tag'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Filter tests'), { target: { value: 'nothing matches' } });
    expect(screen.getByText('No test matches.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Filter tests'), { target: { value: '' } });
    const toggle = screen.getAllByRole('button', { expanded: true })[0]!;
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(screen.getAllByRole('button', { name: 'Run file' })[0]!);
    await waitFor(() =>
      expect(calls.filter((call) => call.url.endsWith('/runs')).at(-1)?.body).toEqual({
        stage: 'local',
        target: 'spec/api/login.spec.ts',
      }),
    );
    act(() => navigate('/tests'));
    fireEvent.click(await screen.findByRole('button', { name: 'List again' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('overview?refresh=1'))).toBe(true));
  });

  it('says why the tests could not be listed', async () => {
    mockApi({ 'GET /api/projects/saucedemo/overview': () => answer(400, { error: 'Playwright failed' }) });
    open('/tests');
    expect(await screen.findByText('Playwright failed')).toBeTruthy();
  });
});

describe('setup, create and result actions', () => {
  it('runs the setup checks', async () => {
    const calls = mockApi({
      'GET /api/projects/saucedemo/doctor': () =>
        answer(200, {
          problems: 1,
          warnings: 1,
          items: [
            { kind: 'section', title: 'Runtime', checks: [{ status: 'ok', message: 'Node.js 24' }] },
            { kind: 'stage', name: 'local', description: 'Public shop', facts: [['web', 'https://x/']] },
            {
              kind: 'check',
              check: { status: 'fail', message: 'secret missing', hint: 'add it', help: 'secrets' },
            },
            { kind: 'check', check: { status: 'warn', message: 'plain text', detail: 'demo' } },
          ],
        }),
    });
    open('/setup');
    fireEvent.click(await screen.findByRole('checkbox', { name: /Also check this machine/ }));
    fireEvent.click(screen.getByRole('button', { name: /Check saucedemo/ }));
    expect(await screen.findByText('1 problem, 1 warning')).toBeTruthy();
    expect(screen.getByText('add it')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Environments' }).getAttribute('href')).toBe(
      '/docs/guide/environments#secrets',
    );
    expect(calls.find((call) => call.url.includes('/doctor'))!.url).toContain('setup=1');
  });

  it('shows a failing setup check', async () => {
    mockApi({ 'GET /api/projects/saucedemo/doctor': () => answer(500, { error: 'boom' }) });
    open('/setup');
    fireEvent.click(await screen.findByRole('button', { name: /Check saucedemo/ }));
    expect(await screen.findByText('boom')).toBeTruthy();
  });

  it('creates a spec, a stage and a project', async () => {
    const calls = mockApi({
      'POST /api/create': (call) =>
        call.body?.name === 'taken'
          ? answer(400, { error: 'exists already' })
          : answer(202, { created: [`projects/x/${String(call.body?.name)}`], hint: 'Run npm install' }),
    });
    open('/create');
    fireEvent.change(await screen.findByPlaceholderText('checkout'), { target: { value: 'cart' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Kind' }), { target: { value: 'api' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('projects/x/cart')).toBeTruthy();
    expect(calls.at(-1)!.body).toEqual({ kind: 'spec', specKind: 'api', name: 'cart', project: 'saucedemo' });

    fireEvent.click(screen.getByRole('tab', { name: 'Stage' }));
    fireEvent.change(screen.getByPlaceholderText('test'), { target: { value: 'taken' } });
    fireEvent.change(screen.getByPlaceholderText('https://app.test.example.com/'), {
      target: { value: 'https://x.example/' },
    });
    fireEvent.click(screen.getByRole('checkbox', { name: /Oracle/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('exists already')).toBeTruthy();
    expect(calls.at(-1)!.body).toMatchObject({ kind: 'stage', withDatabase: true });

    fireEvent.click(screen.getByRole('tab', { name: 'Project' }));
    fireEvent.change(screen.getByPlaceholderText('onlinebanking'), { target: { value: 'shop' } });
    fireEvent.change(screen.getByPlaceholderText('https://example.com/'), {
      target: { value: 'https://s/' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Create' }));
    expect(await screen.findByText('Run npm install')).toBeTruthy();
  });

  it('opens reports and traces, re-runs failed tests and debugs one', async () => {
    const calls = mockApi({
      'POST /api/projects/saucedemo/reports': (call) =>
        call.body?.kind === 'playwright'
          ? answer(400, { error: 'No report yet' })
          : answer(202, { stage: 'local' }),
      'POST /api/projects/saucedemo/traces': () => answer(202, { opened: true }),
    });
    open('/results');
    expect(await screen.findByLabelText('Last 3 runs')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Serenity/JS report' }));
    expect(await screen.findByText(/Serenity\/JS report opens/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Playwright report' }));
    expect(await screen.findByText('No report yet')).toBeTruthy();

    fireEvent.click(screen.getByText('adds a product'));
    fireEvent.click(await screen.findByRole('button', { name: 'Open trace' }));
    expect(await screen.findByText(/trace viewer opens/)).toBeTruthy();
    expect(calls.find((call) => call.url.endsWith('/traces'))!.body).toEqual({
      trace: 'local/cart/trace.zip',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Debug' }));
    await waitFor(() =>
      expect(calls.find((call) => call.url.endsWith('/debug'))?.body).toEqual({
        stage: 'local',
        target: 'spec/web/cart.spec.ts:9',
      }),
    );
    act(() => navigate('/results'));
    fireEvent.click(await screen.findByRole('button', { name: 'Re-run failed' }));
    await waitFor(() =>
      expect(calls.find((call) => call.url.endsWith('/runs'))?.body).toEqual({
        stage: 'local',
        lastFailed: true,
      }),
    );
  });
});

describe('cockpit helpers', () => {
  it('builds the command line of a run', () => {
    expect(commandFor('p', 'local', [], [], false)).toBe('cova run -p p --stage local');
    expect(commandFor('p', 'test', ['chromium', 'firefox'], ['@a', '@b'], true)).toBe(
      'cova run -p p --stage test --browsers chromium,firefox --tag @a --tag @b --last-failed',
    );
    expect(testCount(1)).toBe('1 test');
    expect(testCount(3)).toBe('3 tests');
  });

  it('groups and filters tests', () => {
    expect(groupTests(testCases, '', '').map(([file, list]) => [file, list.length])).toEqual([
      ['api/login.spec.ts', 1],
      ['web/cart.spec.ts', 2],
    ]);
    expect(groupTests(testCases, 'cart REMOVES', '')[0]![1]).toHaveLength(1);
    expect(groupTests(testCases, '', '@api')).toHaveLength(1);
  });

  it('links a file to VS Code', () => {
    expect(editorLink('/home/me/cova/', 'spec/a b.spec.ts', 3)).toBe(
      'vscode://file/home/me/cova/spec/a%20b.spec.ts:3',
    );
    expect(editorLink('C:\\cova', 'spec/a.spec.ts')).toBe('vscode://file/C:/cova/spec/a.spec.ts');
  });
});
