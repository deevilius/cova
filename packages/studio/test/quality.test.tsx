import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LibraryCase, LibraryInfo, ServiceState } from '../src/api';
import { App } from '../src/App';
import { emptyFilter, filterCases } from '../src/cases';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

type Call = { url: string; method: string; body?: Record<string, unknown> };

const testCase = (fields: Partial<LibraryCase> = {}): LibraryCase => ({
  id: 'SHOP-TC-0001',
  title: 'A customer can add a product to the cart',
  domain: 'shop',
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

/** The standard test case, as the server describes it. */
const standardDefinition: LibraryInfo['definition'] = {
  kinds: ['manual', 'automated', 'both'],
  priorities: ['low', 'medium', 'high', 'critical'],
  fields: [],
  sections: [
    { key: 'preconditions', heading: 'Preconditions', numbered: false, own: false },
    { key: 'steps', heading: 'Steps', numbered: true, own: false },
    { key: 'expectedResults', heading: 'Expected results', numbered: false, own: false },
    { key: 'gherkin', heading: 'Gherkin', numbered: false, own: false },
  ],
};

const library: LibraryInfo = {
  project: 'saucedemo',
  exists: true,
  usesOctane: true,
  prefix: 'SHOP',
  nextId: 'SHOP-TC-0003',
  definition: standardDefinition,
  domains: [
    { name: 'shop', title: 'Shop' },
    { name: 'payment', title: 'Payment' },
  ],
  capabilities: [
    {
      name: 'cart',
      domain: 'shop',
      title: 'Cart',
      jira: { components: ['Cart'], labels: [] },
      confluence: ['12345'],
    },
    {
      name: 'checkout',
      domain: 'payment',
      title: 'Checkout',
      jira: { components: [], labels: [] },
      confluence: [],
    },
  ],
  cases: [
    testCase(),
    testCase({
      id: 'SHOP-TC-0002',
      title: 'A customer can pay by card',
      domain: 'payment',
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
          return answer(200, { stages: [] });
        case 'GET /api/projects/saucedemo/library':
          return answer(200, library);
        case 'GET /api/connections':
          return answer(200, {
            services: [service('jira', true), service('octane', false)],
            store: { kind: 'credential manager' },
            settingsFile: '/home/.cova/settings.json',
          });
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
    expect(ids({ domain: 'payment' })).toEqual(['SHOP-TC-0002']);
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

  it('shows and saves the fields and sections a project adds to its cases', async () => {
    const definition: LibraryInfo['definition'] = {
      ...standardDefinition,
      priorities: ['high', 'critical'],
      fields: [
        { key: 'risk', label: 'Risk class', list: false, values: ['A', 'B'] },
        { key: 'requirement', label: 'FA', description: 'number of the FA', list: true },
      ],
      sections: [
        ...standardDefinition.sections.map((section) =>
          section.key === 'steps' ? { ...section, heading: 'Schritte' } : section,
        ),
        { key: 'cleanup', heading: 'Clean-up', numbered: false, own: true },
      ],
    };
    const calls = mockApi({
      'GET /api/projects/saucedemo/library': () =>
        answer(200, {
          ...library,
          definition,
          cases: [testCase({ fields: { risk: 'A' }, sections: { cleanup: ['empty the cart'] } })],
        }),
      'POST /api/projects/saucedemo/library/cases': () => answer(202, { id: 'SHOP-TC-0001', file: 'f' }),
    });
    open('/library');
    fireEvent.click(await screen.findByText('A customer can add a product to the cart'));
    const detail = await screen.findByRole('article');
    expect(within(detail).getByRole('heading', { name: 'Schritte' })).toBeTruthy();
    expect(within(detail).getByText('Risk class')).toBeTruthy();
    expect(within(detail).getByText('empty the cart')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
    const form = screen.getByRole('form', { name: 'Edit test case' });
    const options = within(form).getByRole<HTMLSelectElement>('combobox', { name: 'Priority' }).options;
    expect([...options].map((option) => option.value)).toEqual(['high', 'critical']);
    fireEvent.change(within(form).getByRole('combobox', { name: /Risk class/ }), { target: { value: 'B' } });
    fireEvent.change(within(form).getByRole('textbox', { name: /^FA/ }), { target: { value: 'FA-1, FA-2' } });
    fireEvent.change(within(form).getByRole('textbox', { name: /Clean-up/ }), {
      target: { value: 'empty the cart\nlog out' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(calls.some((call) => call.url.endsWith('/library/cases'))).toBe(true));
    expect(calls.find((call) => call.url.endsWith('/library/cases'))?.body).toMatchObject({
      fields: { risk: 'B', requirement: ['FA-1', 'FA-2'] },
      sections: { cleanup: ['empty the cart', 'log out'] },
    });
  });

  it('leaves Octane out of a project that is not connected to it', async () => {
    mockApi({
      'GET /api/projects/saucedemo/library': () => answer(200, { ...library, usesOctane: false }),
    });
    open('/library');
    fireEvent.click(await screen.findByText('A customer can add a product to the cart'));
    expect(await screen.findByRole('button', { name: 'Edit' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Publish to Octane' })).toBeNull();
    expect(screen.queryByRole('combobox', { name: 'Octane' })).toBeNull();
    expect(screen.queryByText(/published to Octane/)).toBeNull();
  });

  it('groups the cases by domain and filters by it', async () => {
    mockApi();
    open('/library');
    expect(await screen.findByRole('heading', { name: 'Shop', level: 2 })).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Domain' }), { target: { value: 'payment' } });
    expect(screen.queryByRole('heading', { name: 'Shop', level: 2 })).toBeNull();
    expect(screen.getByRole('heading', { name: 'Payment', level: 2 })).toBeTruthy();
    const capability = screen.getByRole('combobox', { name: 'Capability' });
    expect(within(capability).queryByRole('option', { name: 'Cart' })).toBeNull();
    expect(within(capability).getByRole('option', { name: 'Checkout' })).toBeTruthy();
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
