import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GateResult, LibraryCase, LibraryInfo, ServiceState } from '../src/api';
import { App } from '../src/App';
import { emptyFilter, filterCases } from '../src/screens/Library';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Call = { url: string; method: string; body?: Record<string, unknown> };

const testCase = (fields: Partial<LibraryCase> = {}): LibraryCase => ({
  id: 'SHOP-TC-0001',
  title: 'A customer can add a product to the cart',
  capability: 'cart',
  kind: 'automated',
  priority: 'high',
  regression: true,
  status: 'reviewed',
  specs: [{ file: 'spec/web/cart.spec.ts', test: 'adds a product' }],
  tags: [],
  jira: ['SHOP-101'],
  preconditions: ['logged in'],
  steps: ['Add the backpack', 'Open the cart'],
  expectedResults: ['the cart shows the backpack'],
  file: 'qa/library/cart/SHOP-TC-0001.md',
  hash: 'h1',
  drift: false,
  ...fields,
});

const library: LibraryInfo = {
  project: 'saucedemo',
  exists: true,
  prefix: 'SHOP',
  nextId: 'SHOP-TC-0003',
  capabilities: [
    { name: 'cart', title: 'Cart', jira: { components: ['Cart'], labels: [] }, confluence: ['12345'] },
    { name: 'checkout', title: 'Checkout', jira: { components: [], labels: [] }, confluence: [] },
  ],
  cases: [
    testCase(),
    testCase({
      id: 'SHOP-TC-0002',
      title: 'A customer can pay by card',
      capability: 'checkout',
      kind: 'manual',
      status: 'published',
      octane: '1002',
      octaneHash: 'old',
      drift: true,
      regression: false,
      specs: [],
      local: { status: 'failed', stage: 'local', finished: Date.now(), test: 'x' },
    }),
  ],
  problems: [{ file: 'qa/library/cart/x.md', level: 'warning', message: 'has no steps' }],
  octaneLink: 'https://octane.example.test/ui/entity-navigation?entityType=test&id={id}',
};

const service = (name: ServiceState['service'], configured: boolean): ServiceState => ({
  service: name,
  title: name[0]!.toUpperCase() + name.slice(1),
  purpose: `the ${name} things`,
  fields: [
    {
      variable: `${name.toUpperCase()}_URL`,
      label: 'Address',
      placeholder: 'https://example.test',
      kind: 'url',
      ...(configured ? { value: 'https://example.test', source: 'settings' as const } : {}),
    },
  ],
  secret: {
    variable: `${name.toUpperCase()}_TOKEN`,
    label: 'API token',
    help: 'your personal token',
    set: configured,
    ...(configured ? { source: 'credential store' } : {}),
  },
  configured,
});

const gate: GateResult = {
  verdict: 'no-go',
  checks: [
    { id: 'scope', title: 'Scope', status: 'pass', detail: '1 test case', items: [] },
    {
      id: 'octane-record',
      title: 'In Octane',
      status: 'fail',
      detail: '1 case(s) are not in Octane',
      items: ['SHOP-TC-0001'],
    },
    { id: 'jenkins', title: 'Jenkins regression green', status: 'skip', detail: 'not connected', items: [] },
  ],
  rows: [
    {
      id: 'SHOP-TC-0001',
      project: 'saucedemo',
      title: 'A customer can add a product to the cart',
      capability: 'cart',
      kind: 'automated',
      priority: 'high',
      status: 'reviewed',
      drift: false,
      specs: ['spec/web/cart.spec.ts#adds a product'],
      tickets: ['SHOP-101'],
      requirements: ['https://wiki.example.test/pages/viewpage.action?pageId=12345'],
      defects: [],
    },
  ],
  tickets: [],
};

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
            projects: [{ name: 'saucedemo' }],
            last: { project: 'saucedemo', stage: 'local' },
          });
        case 'GET /api/projects/saucedemo/stages':
          return answer(200, []);
        case 'GET /api/projects/saucedemo/library':
          return answer(200, library);
        case 'GET /api/connections':
          return answer(200, {
            services: [service('jira', true), service('octane', false)],
            store: { kind: 'credential manager' },
            settingsFile: '/home/.cova/settings.json',
          });
        case 'GET /api/releases':
          return answer(200, {
            releases: [{ version: '2026.12', tickets: ['SHOP-101'], cases: ['SHOP-TC-0001'], file: 'x' }],
            problems: [],
          });
        case 'GET /api/releases/gate':
          return answer(200, { ...gate, release: {}, markdown: '# Release 2026.12 – NO-GO' });
        case 'GET /api/trace':
          return answer(200, { ...gate, verdict: 'incomplete' });
        default:
          return answer(404, { error: `no fake for ${key}` });
      }
    }),
  );
  return calls;
}

function open(path: string) {
  window.history.replaceState(null, '', path);
  return render(<App />);
}

beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('test library', () => {
  it('filters cases by text, status, Octane state and regression', () => {
    const ids = (filter: Partial<typeof emptyFilter>) =>
      filterCases(library, { ...emptyFilter, ...filter }).flatMap(([, cases]) =>
        cases.map((entry) => entry.id),
      );
    expect(ids({})).toEqual(['SHOP-TC-0001', 'SHOP-TC-0002']);
    expect(ids({ query: 'card' })).toEqual(['SHOP-TC-0002']);
    expect(ids({ query: 'shop-101 cart' })).toEqual(['SHOP-TC-0001']);
    expect(ids({ octane: 'missing' })).toEqual(['SHOP-TC-0001']);
    expect(ids({ octane: 'changed' })).toEqual(['SHOP-TC-0002']);
    expect(ids({ regression: true, kind: 'automated' })).toEqual(['SHOP-TC-0001']);
    expect(ids({ capability: 'checkout', status: 'reviewed' })).toEqual([]);
  });

  it('shows a case, publishes it after asking and saves an edit', async () => {
    const calls = mockApi({
      'POST /api/projects/saucedemo/library/publish': () =>
        answer(202, { id: '2001', created: true, url: 'u', file: 'f' }),
      'POST /api/projects/saucedemo/library/cases': () => answer(202, { id: 'SHOP-TC-0001', file: 'f' }),
    });
    open('/library');
    expect(await screen.findByText(/1 problem found/)).toBeTruthy();
    const list = screen.getByLabelText('Test cases');
    expect(within(list).getByText('Octane 1002 · changed')).toBeTruthy();

    fireEvent.click(within(list).getByText('A customer can add a product to the cart'));
    const detail = await screen.findByRole('article');
    expect(within(detail).getByText('Add the backpack')).toBeTruthy();
    fireEvent.click(within(detail).getByRole('button', { name: 'Publish to Octane' }));
    const dialog = screen.getByRole('alertdialog');
    expect(within(dialog).getByText(/Creates a new automated test/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create in Octane' }));
    expect(await screen.findByText('SHOP-TC-0001 created in Octane as 2001.')).toBeTruthy();
    expect(calls.find((call) => call.url.endsWith('/library/publish'))?.body).toEqual({ id: 'SHOP-TC-0001' });

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit test case' });
    fireEvent.change(within(form).getByRole('textbox', { name: /^Steps/ }), {
      target: { value: 'Add the backpack\n\nPay' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('/library/cases'))).toBe(true));
    expect(calls.find((call) => call.url.endsWith('/library/cases'))?.body).toMatchObject({
      id: 'SHOP-TC-0001',
      steps: ['Add the backpack', 'Pay'],
      jira: ['SHOP-101'],
      specs: ['spec/web/cart.spec.ts#adds a product'],
    });
  });

  it('refuses to publish a draft', async () => {
    mockApi({
      'GET /api/projects/saucedemo/library': () =>
        answer(200, { ...library, cases: [testCase({ status: 'draft' })] }),
    });
    open('/library');
    fireEvent.click(await screen.findByText('A customer can add a product to the cart'));
    const publish = await screen.findByRole('button', { name: 'Publish to Octane' });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    expect(publish.getAttribute('title')).toMatch(/reviewed/);
  });
});

describe('connections', () => {
  it('shows each service and saves a token without showing it again', async () => {
    const calls = mockApi({
      'POST /api/connections': () =>
        answer(202, {
          services: [service('jira', true), service('octane', true)],
          store: { kind: 'credential manager' },
          settingsFile: 's',
        }),
      'POST /api/connections/test': () => answer(502, { error: 'Jira answered 401' }),
    });
    open('/connections');
    const jira = await screen.findByRole('region', { name: 'Jira' });
    expect(within(jira).getByText('configured')).toBeTruthy();
    fireEvent.click(within(jira).getByRole('button', { name: 'Test connection' }));
    expect(await within(jira).findByText('Jira answered 401')).toBeTruthy();

    const octane = screen.getByRole('region', { name: 'Octane' });
    fireEvent.change(within(octane).getByLabelText('Octane Address'), {
      target: { value: 'https://octane.example.test' },
    });
    fireEvent.change(within(octane).getByLabelText('Octane API token'), { target: { value: 'secret' } });
    fireEvent.click(within(octane).getByRole('button', { name: 'Save' }));
    expect(await within(octane).findByText('Saved.')).toBeTruthy();
    expect(calls.find((call) => call.method === 'POST' && call.url === '/api/connections')?.body).toEqual({
      service: 'octane',
      values: { OCTANE_URL: 'https://octane.example.test' },
      secret: 'secret',
    });
    expect((within(octane).getByLabelText('Octane API token') as HTMLInputElement).value).toBe('');
  });
});

describe('releases and traceability', () => {
  it('shows the gate of a release with its verdict and checks', async () => {
    mockApi();
    open('/releases');
    expect(await screen.findByText(/NO-GO – at least one check failed/)).toBeTruthy();
    expect(screen.getByText(/1 case\(s\) are not in Octane/)).toBeTruthy();
    expect(screen.getByRole('table', { name: 'Traceability' })).toBeTruthy();
  });

  it('suggests a scope from Jira and saves it', async () => {
    const calls = mockApi({
      'GET /api/jira/versions': () =>
        answer(200, {
          project: 'SHOP',
          versions: [{ id: '1', name: '2027.1', released: false, archived: false }],
        }),
      'POST /api/releases/suggest': () =>
        answer(202, {
          jira: 'SHOP',
          version: '2027.1',
          tickets: [
            {
              key: 'SHOP-201',
              summary: 'New cart badge',
              status: 'Done',
              done: true,
              components: ['Cart'],
              labels: [],
              url: 'u',
              capabilities: ['saucedemo/cart'],
            },
          ],
          capabilities: [
            {
              project: 'saucedemo',
              capability: 'cart',
              title: 'Cart',
              tickets: ['SHOP-201'],
              cases: ['SHOP-TC-0001'],
              confluence: [],
            },
          ],
          suggested: ['SHOP-TC-0001'],
          unmapped: [],
        }),
      'POST /api/releases': () => answer(202, { file: 'qa/releases/2027.1.yml' }),
    });
    open('/releases');
    fireEvent.click(await screen.findByRole('button', { name: 'New release' }));
    fireEvent.change(screen.getByLabelText('Jira project'), { target: { value: 'shop' } });
    fireEvent.click(screen.getByRole('button', { name: 'Load fix versions' }));
    fireEvent.change(await screen.findByRole('combobox', { name: 'Fix version' }), {
      target: { value: '2027.1' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Suggest scope from Jira' }));
    expect(await screen.findByText('New cart badge')).toBeTruthy();
    const checkbox = await screen.findByRole('checkbox', { name: /SHOP-TC-0001/ });
    expect((checkbox as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Save scope' }));
    await waitFor(() =>
      expect(calls.find((call) => call.method === 'POST' && call.url === '/api/releases')?.body).toEqual({
        version: '2027.1',
        jira: 'SHOP',
        tickets: ['SHOP-201'],
        cases: ['SHOP-TC-0001'],
      }),
    );
  });

  it('traces the whole library', async () => {
    mockApi();
    open('/traceability');
    const table = await screen.findByRole('table', { name: 'Traceability' });
    expect(within(table).getByText('page 12345')).toBeTruthy();
    expect(within(table).getByText('not in Octane')).toBeTruthy();
    expect(screen.getByText(/1 not in Octane/)).toBeTruthy();
  });
});
