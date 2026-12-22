import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ago, duration, total } from '../src/api';
import { App } from '../src/App';
import { searchRoutes } from '../src/components/CommandPalette';
import { navigate, routeOf, routes } from '../src/routes';

const stages = [
  {
    project: 'saucedemo',
    name: 'local',
    default: true,
    baseUrl: 'https://www.saucedemo.com/',
    apiUrl: 'https://www.saucedemo.com/',
    roles: ['standard'],
    onlyTags: [],
    excludeTags: [],
    production: false,
    ai: 'auto',
    placeholder: false,
  },
  {
    project: 'saucedemo',
    name: 'prod',
    default: false,
    baseUrl: 'https://prod.placeholder.invalid/',
    apiUrl: 'https://prod.placeholder.invalid/',
    roles: [],
    onlyTags: ['@prod-safe'],
    excludeTags: [],
    production: true,
    ai: 'blocked',
    placeholder: true,
  },
];

const failure = {
  title: 'lets a customer add products to the cart',
  location: 'web/cart.spec.ts:9',
  project: 'local-chromium',
  error: 'Expected 2 items',
  details: 'Expected 2 items\nReceived 1',
  verdict: { kind: 'product', reason: 'The application shows another result than the test expects.' },
};

const results = [
  {
    project: 'saucedemo',
    stage: 'local',
    finished: Date.now() - 5 * 60_000,
    summary: {
      passed: 8,
      failed: 1,
      flaky: 1,
      skipped: 0,
      duration: 6200,
      projects: { 'local-chromium': { passed: 8, failed: 1, flaky: 1, skipped: 0 } },
      failures: [failure],
      flakes: [{ ...failure, title: 'lets a customer log in', location: 'web/login.spec.ts:8' }],
    },
    reports: { serenity: true, playwright: true },
    history: [
      { finished: 1, duration: 5000, passed: 10, failed: 0, flaky: 0, skipped: 0 },
      { finished: 2, duration: 6200, passed: 8, failed: 1, flaky: 1, skipped: 0 },
    ],
  },
];

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function mockApi(overrides: Record<string, () => Response> = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (overrides[url]) {
      return overrides[url]();
    }
    if (url === '/api/session') {
      return answer(200, {
        version: '0.5.0',
        workspace: 'cova',
        root: '/cova',
        projects: [{ name: 'saucedemo', description: 'Reference shop' }, { name: 'restful-booker' }],
        last: { project: 'saucedemo' },
      });
    }
    if (url === '/api/projects/saucedemo/stages') {
      return answer(200, { stages });
    }
    if (url.startsWith('/api/projects/')) {
      return answer(200, url.endsWith('/stages') ? { stages: [] } : []);
    }
    if (url === '/api/results') {
      return answer(200, results);
    }
    return answer(404, { error: 'nope' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('COVA Studio', () => {
  it('asks to start "cova app" when the browser is not signed in', async () => {
    mockApi({ '/api/session': () => answer(401, { error: 'Not signed in.' }) });
    render(<App />);
    expect(await screen.findByText('Not signed in.')).toBeTruthy();
  });

  it('shows an error when the server is gone', async () => {
    mockApi({ '/api/session': () => answer(500, { error: 'boom' }) });
    render(<App />);
    expect(await screen.findByText('boom')).toBeTruthy();
  });

  it('opens on the project of the last session with its last run and stage', async () => {
    mockApi();
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'saucedemo', level: 1 })).toBeTruthy();
    await screen.findByText('https://www.saucedemo.com/');
    expect(await screen.findByText(/10 tests · 6.2 s/)).toBeTruthy();
    const failed = screen.getByRole('region', { name: 'Failed tests' });
    expect(within(failed).getByText('lets a customer add products to the cart')).toBeTruthy();
    const unstable = screen.getByRole('region', { name: 'Unstable tests' });
    expect(within(unstable).getByText('lets a customer log in')).toBeTruthy();
    expect(screen.getByText(/Comdirect Validation Engine/)).toBeTruthy();
  });

  it('shows the last run in the core and leads to its failures', async () => {
    mockApi();
    render(<App />);
    const deck = await screen.findByRole('region', { name: 'Overview' });
    const core = within(deck).getByRole('status');
    await waitFor(() => expect(core.textContent).toBe('1 failed'));
    expect(deck.className).toContain('core-failed');
    expect(deck.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true');
    expect(within(deck).getByRole('button', { name: 'Run tests on local' })).toBeTruthy();
    fireEvent.click(within(deck).getByRole('button', { name: 'See the 1 failure' }));
    expect(window.location.pathname + window.location.search).toBe('/results?run=saucedemo%2Flocal');
  });

  it('opens the error of a failed test in the results', async () => {
    mockApi();
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /^Show error: lets a customer add/ }));
    expect(await screen.findByText(/Received 1/)).toBeTruthy();
  });

  it.each([
    [{ passed: 9, failed: 0, flaky: 1 }, 'core-flaky', '1 flaky', 'Check advised'],
    [{ passed: 10, failed: 0, flaky: 0 }, 'core-passed', '10 passed', 'All systems go'],
  ])('colours the core by the outcome %o', async (counts, className, value, caption) => {
    const summary = { ...results[0]!.summary, ...counts, failures: [], flakes: [] };
    mockApi({ '/api/results': () => answer(200, [{ ...results[0], summary }]) });
    render(<App />);
    expect(await screen.findByText(caption)).toBeTruthy();
    const deck = screen.getByRole('region', { name: 'Overview' });
    expect(deck.className).toContain(className);
    expect(within(deck).getByRole('status').textContent).toBe(value);
    expect(screen.queryByRole('region', { name: 'Failed tests' })).toBeNull();
  });

  it('never shows the run of another stage as the result of the chosen one', async () => {
    mockApi();
    render(<App />);
    const stage = await screen.findByRole('combobox', { name: 'Stage' });
    await waitFor(() => expect((stage as HTMLSelectElement).options.length).toBe(2));
    fireEvent.change(stage, { target: { value: 'prod' } });
    const deck = screen.getByRole('region', { name: 'Overview' });
    await waitFor(() => expect(deck.className).toContain('core-idle'));
    expect(await within(deck).findByText(/The last run of this project was on local/)).toBeTruthy();
    expect(within(deck).getByRole('status').textContent).toBe('0 runs');
    expect(screen.queryByRole('region', { name: 'Failed tests' })).toBeNull();
    fireEvent.click(within(deck).getByRole('button', { name: 'Results of local' }));
    expect(window.location.pathname).toBe('/results');
  });

  it('opens and closes the menu of a narrow window', async () => {
    mockApi();
    const { container } = render(<App />);
    const menu = await screen.findByRole('button', { name: 'Menu' });
    const shell = container.querySelector('.shell')!;
    fireEvent.click(menu);
    expect(shell.className).toContain('menu-open');
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(shell.className).not.toContain('menu-open');
    fireEvent.click(menu);
    fireEvent.click(screen.getByRole('link', { name: /Results/ }));
    await waitFor(() => expect(shell.className).not.toContain('menu-open'));
  });

  it('warns on a production stage', async () => {
    mockApi();
    render(<App />);
    const stage = await screen.findByRole('combobox', { name: 'Stage' });
    await waitFor(() => expect((stage as HTMLSelectElement).options.length).toBe(2));
    fireEvent.change(stage, { target: { value: 'prod' } });
    expect((await screen.findByRole('alert')).textContent).toContain('Production stage');
    expect(window.localStorage.getItem('cova-studio:selection')).toContain('prod');
  });

  it('opens a stage that is not in the list by its name and remembers it', async () => {
    const [local] = stages;
    const routes = {
      '/api/projects/saucedemo/stages': () => answer(200, { stages, others: 'testxx' }),
      '/api/projects/saucedemo/stages?stage=test77': () =>
        answer(200, { stages: [{ ...local, name: 'test77', default: false }], others: 'testxx' }),
      '/api/projects/saucedemo/stages?stage=test7': () => answer(404, { error: 'No stage "test7".' }),
    };
    mockApi(routes);
    const first = render(<App />);
    const picker = () => screen.findByRole('combobox', { name: 'Stage' });
    await screen.findByRole('option', { name: 'Other…' });
    fireEvent.change(await picker(), { target: { value: '…' } });
    const input = await screen.findByRole('textbox', { name: 'Stage' });
    fireEvent.change(input, { target: { value: 'test7' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use' }));
    expect(await screen.findByText('No stage "test7".')).toBeTruthy();
    fireEvent.change(input, { target: { value: ' Test77 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use' }));
    await waitFor(async () => expect(((await picker()) as HTMLSelectElement).value).toBe('test77'));

    first.unmount();
    render(<App />);
    await waitFor(async () => expect(((await picker()) as HTMLSelectElement).value).toBe('test77'));
  });

  it('shows the title of a project and keeps its folder name for the API', async () => {
    const fetchMock = mockApi({
      '/api/session': () =>
        answer(200, {
          version: '0.5.0',
          workspace: 'cova',
          root: '/cova',
          projects: [{ name: 'comdirect-web', title: 'Comdirect Webseite' }],
          last: { project: 'comdirect-web' },
        }),
    });
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Comdirect Webseite', level: 1 })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Comdirect Webseite' })).toBeTruthy();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/projects/comdirect-web/stages', expect.anything()),
    );
  });

  it('switches the project', async () => {
    const fetchMock = mockApi();
    render(<App />);
    const project = await screen.findByRole('combobox', { name: 'Project' });
    fireEvent.change(project, { target: { value: 'restful-booker' } });
    expect(await screen.findByRole('heading', { name: 'restful-booker', level: 1 })).toBeTruthy();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith('/api/projects/restful-booker/stages', expect.anything()),
    );
    expect(await screen.findByText('No run yet')).toBeTruthy();
  });

  it('shows results with failed and flaky tests and their errors', async () => {
    mockApi();
    window.history.replaceState(null, '', '/results');
    render(<App />);
    const detail = await screen.findByRole('region', { name: 'Run saucedemo · local' });
    const test = within(detail).getByRole('button', { name: /lets a customer add products/ });
    fireEvent.click(test);
    expect(within(detail).getByText(/Received 1/)).toBeTruthy();
    fireEvent.click(test);
    expect(within(detail).queryByText(/Received 1/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /saucedemo · local/ }));
    expect(document.title).toBe('Results · COVA Studio');
  });

  it('says so when there are no results', async () => {
    mockApi({ '/api/results': () => answer(200, []) });
    window.history.replaceState(null, '', '/results');
    render(<App />);
    expect(await screen.findByText(/No results yet/)).toBeTruthy();
  });

  it('opens the quality screens and finds unknown paths', async () => {
    mockApi({
      '/api/projects/saucedemo/library': () =>
        answer(200, {
          project: 'saucedemo',
          exists: false,
          prefix: 'SAUCE',
          nextId: 'SAUCE-TC-0001',
          capabilities: [],
          cases: [],
          problems: [],
        }),
    });
    window.history.replaceState(null, '', '/library');
    render(<App />);
    expect(await screen.findByRole('heading', { name: /Regression library/ })).toBeTruthy();
    expect(await screen.findByText(/has no test library yet/)).toBeTruthy();
    act(() => navigate('/nowhere'));
    expect(await screen.findByRole('heading', { name: 'Not found' })).toBeTruthy();
  });

  it('navigates with the sidebar, g + key and the command palette', async () => {
    mockApi();
    render(<App />);
    await screen.findByRole('heading', { name: 'saucedemo', level: 1 });

    fireEvent.click(screen.getByRole('link', { name: /Results/ }));
    expect(window.location.pathname).toBe('/results');

    fireEvent.keyDown(window, { key: 'g' });
    fireEvent.keyDown(window, { key: 'h' });
    expect(window.location.pathname).toBe('/');

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const search = await screen.findByRole('textbox', { name: 'Search screens' });
    fireEvent.change(search, { target: { value: 'tree debug' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(window.location.pathname).toBe('/tests');
    expect(screen.queryByRole('dialog')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /^Search/ }));
    const again = await screen.findByRole('textbox', { name: 'Search screens' });
    fireEvent.keyDown(again, { key: 'ArrowDown' });
    fireEvent.keyDown(again, { key: 'ArrowUp' });
    fireEvent.change(again, { target: { value: 'zzzz' } });
    expect(screen.getByText('Nothing found.')).toBeTruthy();
    fireEvent.keyDown(again, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('orders the sidebar along the lifecycle and folds settings and help', async () => {
    mockApi();
    render(<App />);
    await screen.findByRole('heading', { name: 'saucedemo', level: 1 });
    const sidebar = screen.getByRole('complementary', { name: 'Navigation' });
    expect(within(sidebar).getByText('Work')).toBeTruthy();
    expect(within(sidebar).getByText('Library')).toBeTruthy();
    expect(within(sidebar).getByText('Automation')).toBeTruthy();
    expect(within(sidebar).queryByRole('link', { name: /Releases/ })).toBeNull();
    expect(within(sidebar).queryByRole('link', { name: /Test explorer/ })).toBeNull();
    expect(within(sidebar).queryByRole('link', { name: /Connections/ })).toBeNull();

    const settings = within(sidebar).getByRole('button', { name: /Settings & help/ });
    expect(settings.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(settings);
    expect(settings.getAttribute('aria-expanded')).toBe('true');
    expect(window.localStorage.getItem('cova-studio:nav-open')).toBe('Settings & help');
    fireEvent.click(within(sidebar).getByRole('link', { name: /Connections/ }));
    expect(window.location.pathname).toBe('/connections');
    fireEvent.click(settings);
    expect(settings.getAttribute('aria-expanded')).toBe('true'); // holds the current screen
    expect(window.localStorage.getItem('cova-studio:nav-open')).toBe('Settings & help');

    act(() => navigate('/tests'));
    expect(await screen.findByRole('tab', { name: 'Test tree', selected: true })).toBeTruthy();
    expect(
      within(sidebar)
        .getByRole('link', { name: /Run tests/ })
        .getAttribute('aria-current'),
    ).toBe('page');
    fireEvent.click(screen.getByRole('tab', { name: 'By tag' }));
    expect(window.location.pathname).toBe('/run');
  });

  it('lists my tickets with their FA, progress and next step, filtered by fix version', async () => {
    const ticket = {
      key: 'SHOP-101',
      summary: 'Pay by invoice',
      type: 'Story',
      status: 'In Progress',
      done: false,
      url: 'https://jira.placeholder.invalid/browse/SHOP-101',
      fixVersions: ['2026.12'],
      epic: 'SHOP-90',
      requirements: [{ title: 'FA Checkout', url: 'https://wiki.placeholder.invalid/pages/1' }],
      progress: { cases: 3, drafts: 0, inOctane: 3, forOctane: 3, automated: 0 },
    };
    const fetchMock = mockApi({
      '/api/connections': () =>
        answer(200, {
          services: [{ service: 'jira', configured: true }],
          store: { kind: 'file' },
          settingsFile: 'x',
        }),
      '/api/jira/versions': () =>
        answer(200, {
          project: 'SHOP',
          versions: [
            { id: '1', name: '2026.11', released: true, archived: false },
            { id: '2', name: '2026.12', released: false, archived: false },
          ],
        }),
      '/api/tickets': () =>
        answer(200, {
          field: 'Test-Verantwortlicher',
          tickets: [
            ticket,
            {
              ...ticket,
              key: 'SHOP-102',
              epic: undefined,
              requirements: [],
              progress: { cases: 0, drafts: 0, inOctane: 0, forOctane: 0, automated: 0 },
            },
          ],
        }),
      '/api/tickets?fixVersion=2026.12': () =>
        answer(200, { field: 'Test-Verantwortlicher', fixVersion: '2026.12', tickets: [] }),
    });
    render(<App />);
    const table = await screen.findByRole('table', { name: 'My tickets' });
    expect(within(table).getByRole('link', { name: 'SHOP-101' }).getAttribute('href')).toBe(
      '/tickets/SHOP-101',
    );
    expect(within(table).getByRole('link', { name: 'FA Checkout' })).toBeTruthy();
    expect(within(table).getByText('3 cases · 3 in Octane · 0 automated')).toBeTruthy();
    expect(within(table).getByRole('button', { name: 'Choose automation: SHOP-101' })).toBeTruthy();
    expect(within(table).getByRole('button', { name: 'Design test cases: SHOP-102' })).toBeTruthy();
    const next = screen.getByRole('region', { name: 'Next ticket' });
    expect(within(next).getByText('SHOP-101 Pay by invoice')).toBeTruthy();
    expect(within(next).getByText('3 test cases, none automated yet')).toBeTruthy();
    expect(within(next).getByText('Automate').getAttribute('aria-current')).toBe('step');
    expect(within(table).getByText('none')).toBeTruthy();

    const filter = screen.getByRole('combobox', { name: 'Fix version' });
    expect(within(filter).queryByRole('option', { name: '2026.11' })).toBeNull();
    fireEvent.change(filter, { target: { value: '2026.12' } });
    expect(
      await screen.findByText(
        /No open ticket assigned to you or with you in “Test-Verantwortlicher” in 2026.12/,
      ),
    ).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledWith('/api/tickets?fixVersion=2026.12', expect.anything());
    expect(within(next).getByText('No open ticket')).toBeTruthy();

    fireEvent.change(filter, { target: { value: '' } });
    fireEvent.click(await within(next).findByRole('button', { name: 'Choose automation: SHOP-101' }));
    expect(window.location.pathname + window.location.search).toBe('/tickets/SHOP-101?step=automate');
  });

  it('asks to connect Jira before it lists tickets', async () => {
    mockApi({
      '/api/connections': () =>
        answer(200, {
          services: [{ service: 'jira', configured: false }],
          store: { kind: 'file' },
          settingsFile: 'x',
        }),
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Set up Jira' }));
    expect(window.location.pathname).toBe('/connections');
  });

  it('asks for the addresses of the test environments without a token', async () => {
    mockApi({
      '/api/connections': () =>
        answer(200, {
          services: [
            {
              service: 'environments',
              title: 'Test environments',
              purpose: 'the addresses',
              fields: [{ variable: 'PROTRADER_URL', label: 'Protrader', placeholder: 'https://{env}/' }],
              configured: false,
            },
          ],
          store: { kind: 'file' },
          settingsFile: 'x',
        }),
    });
    window.history.replaceState(null, '', '/connections');
    render(<App />);
    const card = await screen.findByRole('region', { name: 'Test environments' });
    expect(within(card).getByLabelText('Test environments Protrader')).toBeTruthy();
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Save']);
    expect(card.querySelector('input[type=password]')).toBeNull();
  });

  it('shows what Jira answered', async () => {
    mockApi({
      '/api/connections': () =>
        answer(200, {
          services: [{ service: 'jira', configured: true }],
          store: { kind: 'file' },
          settingsFile: 'x',
        }),
      '/api/tickets': () =>
        answer(502, { error: 'Jira answered 400: Field Test-Verantwortlicher does not exist' }),
    });
    render(<App />);
    expect(await screen.findByText(/Field Test-Verantwortlicher does not exist/)).toBeTruthy();
  });

  it('toggles and remembers the theme', async () => {
    mockApi();
    render(<App />);
    const toggle = await screen.findByRole('button', { name: /Switch to (dark|light) theme/ });
    const before = document.documentElement.dataset.theme;
    fireEvent.click(toggle);
    expect(document.documentElement.dataset.theme).not.toBe(before);
    expect(window.localStorage.getItem('cova-studio:theme')).toBe(document.documentElement.dataset.theme);
  });
});

describe('helpers', () => {
  it('searches routes by every word', () => {
    expect(searchRoutes('octane').map((route) => route.path)).toEqual([
      '/library',
      '/connections',
      '/tickets',
    ]);
    expect(searchRoutes('').length).toBe(routes.length);
    expect(routeOf('/results')?.title).toBe('Results');
  });

  it('formats times and counts', () => {
    const now = 1_000_000_000;
    expect(ago(now, now)).toBe('just now');
    expect(ago(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(ago(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(ago(now - 72 * 3_600_000, now)).toBe('3 d ago');
    expect(duration(6200)).toBe('6.2 s');
    expect(duration(184_000)).toBe('3 min 4 s');
    expect(total({ passed: 1, failed: 2, flaky: 3, skipped: 4 })).toBe(10);
  });
});
