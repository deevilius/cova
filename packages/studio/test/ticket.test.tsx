import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { LibraryCase, TicketDetail } from '../src/api';
import { App } from '../src/App';
import { navigate } from '../src/routes';
import { designSource, ticketKey } from '../src/screens/Ticket';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const baseCase: LibraryCase & { project: string } = {
  id: 'SAUCE-TC-0001',
  title: 'A customer can pay by invoice',
  capability: 'checkout',
  kind: 'manual',
  priority: 'high',
  regression: true,
  status: 'draft',
  specs: [],
  tags: [],
  jira: ['SHOP-101'],
  preconditions: [],
  steps: ['Order'],
  expectedResults: ['Invoice'],
  file: 'qa/library/checkout/SAUCE-TC-0001.md',
  hash: 'h1',
  drift: false,
  project: 'saucedemo',
};

const detail: TicketDetail = {
  ticket: {
    key: 'SHOP-101',
    summary: 'Pay by invoice',
    type: 'Story',
    status: 'In Progress',
    done: false,
    url: 'https://jira.placeholder.invalid/browse/SHOP-101',
    fixVersions: ['2026.12'],
    epic: 'SHOP-90',
    requirements: [{ title: 'FA Checkout', url: 'https://wiki.placeholder.invalid/pages/1' }],
    progress: { cases: 3, inOctane: 1, automated: 0 },
  },
  description: 'h2. Goal\nPay later.',
  cases: [
    baseCase,
    { ...baseCase, id: 'SAUCE-TC-0002', status: 'reviewed', file: 'qa/library/checkout/SAUCE-TC-0002.md' },
    {
      ...baseCase,
      id: 'SAUCE-TC-0003',
      status: 'published',
      octane: '4711',
      drift: false,
      kind: 'automated',
      specs: [{ file: 'spec/web/checkout.spec.ts' }],
    },
  ],
  octaneLink: 'https://octane.placeholder.invalid/test?id={id}',
};

function mockApi(ticket: () => Response = () => answer(200, detail)) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    if (url === '/api/session') {
      return answer(200, {
        version: '0.6.0',
        workspace: 'cova',
        root: '/cova',
        projects: [{ name: 'saucedemo' }],
        last: { project: 'saucedemo' },
      });
    }
    if (url === '/api/projects/saucedemo/stages') {
      return answer(200, []);
    }
    if (url === '/api/tickets/SHOP-101') {
      return ticket();
    }
    if (url === '/api/chat' && method === 'POST') {
      return answer(200, {
        id: 1,
        agent: 'planner',
        title: 'Generate test cases',
        status: 'starting',
        items: [],
      });
    }
    if (url === '/api/projects/saucedemo/library/cases' && method === 'POST') {
      return answer(200, { id: 'SAUCE-TC-0001', file: 'x' });
    }
    if (url === '/api/projects/saucedemo/library/publish' && method === 'POST') {
      const { id } = JSON.parse(String(init!.body)) as { id: string };
      return id === 'SAUCE-TC-0002'
        ? answer(200, { id, created: true, url: 'u', file: 'f' })
        : answer(502, { error: 'Octane answered 403' });
    }
    return answer(404, { error: 'nope' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const posted = (fetchMock: ReturnType<typeof mockApi>, url: string) =>
  fetchMock.mock.calls
    .filter(([input, init]) => String(input) === url && init?.method === 'POST')
    .map(([, init]) => JSON.parse(String(init!.body)) as Record<string, unknown>);

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/tickets/SHOP-101');
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('helpers', () => {
  it('reads the key of the path', () => {
    expect(ticketKey('/tickets/SHOP-101')).toBe('SHOP-101');
    expect(ticketKey('/tickets')).toBeUndefined();
    expect(ticketKey('/tickets/')).toBeUndefined();
  });

  it('gives the planner the ticket, its FA and its description, cut when long', () => {
    const source = designSource(detail);
    expect(source).toContain('Jira ticket SHOP-101: Pay by invoice');
    expect(source).toContain('Business requirement (Confluence): https://wiki.placeholder.invalid/pages/1');
    expect(source).toContain('Pay later.');
    const long = designSource({ ...detail, description: 'x'.repeat(20_000) });
    expect(long).toContain('[…cut]');
    expect(long.length).toBeLessThan(13_000);
    expect(designSource({ ...detail, description: ' ' })).not.toContain('Description');
  });
});

describe('ticket workspace', () => {
  it('shows the lifecycle and checks the FA with the analyst', async () => {
    const fetchMock = mockApi();
    render(<App />);
    expect(await screen.findByRole('heading', { name: /SHOP-101 Pay by invoice/ })).toBeTruthy();
    const lifecycle = screen.getByRole('list', { name: 'Lifecycle' });
    expect(within(lifecycle).getByText('Publish').closest('li')?.getAttribute('aria-current')).toBe('step');
    expect(screen.getByRole('link', { name: /My tickets/ }).getAttribute('aria-current')).toBe('page');

    fireEvent.click(screen.getByRole('button', { name: 'Check with the analyst' }));
    await waitFor(() => expect(window.location.pathname).toBe('/ai'));
    expect(posted(fetchMock, '/api/chat')).toEqual([
      { agent: 'check', input: 'https://wiki.placeholder.invalid/pages/1' },
    ]);
  });

  it('generates the cases of the ticket, manual or with Gherkin, and marks a draft reviewed', async () => {
    const fetchMock = mockApi();
    render(<App />);
    await screen.findByRole('heading', { name: /Pay by invoice/ });
    fireEvent.click(screen.getByRole('radio', { name: 'Manual steps + Gherkin' }));
    expect(window.localStorage.getItem('cova-studio:ticket-style:SHOP-101')).toBe('gherkin');
    fireEvent.click(screen.getByRole('button', { name: 'Generate test cases with AI' }));
    await waitFor(() => expect(window.location.pathname).toBe('/ai'));
    expect(posted(fetchMock, '/api/chat')[0]).toMatchObject({
      agent: 'plan',
      project: 'saucedemo',
      libraryCases: true,
      gherkin: true,
      ticket: 'SHOP-101',
    });

    act(() => navigate('/tickets/SHOP-101'));
    const table = await screen.findByRole('table', { name: 'Test cases of the ticket' });
    expect(within(table).getByText('1 spec')).toBeTruthy();
    fireEvent.click(within(table).getByRole('button', { name: 'Mark reviewed' }));
    await waitFor(() => expect(posted(fetchMock, '/api/projects/saucedemo/library/cases')).toHaveLength(1));
    expect(posted(fetchMock, '/api/projects/saucedemo/library/cases')[0]).toMatchObject({
      id: 'SAUCE-TC-0001',
      status: 'reviewed',
    });
    fireEvent.click(within(table).getByRole('link', { name: 'SAUCE-TC-0001' }));
    expect(window.location.pathname).toBe('/files');
  });

  it('publishes the chosen reviewed cases to Octane and reports each', async () => {
    const fetchMock = mockApi();
    render(<App />);
    const list = await screen.findByRole('list', { name: 'Cases to publish' });
    expect(within(list).getAllByRole('checkbox')).toHaveLength(1); // only the reviewed one
    const publish = screen.getByRole('button', { name: 'Publish 0 cases to Octane' });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(list).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Publish 1 case to Octane' }));
    expect(await screen.findByText('SAUCE-TC-0002: created in Octane')).toBeTruthy();
    expect(posted(fetchMock, '/api/projects/saucedemo/library/publish')).toEqual([{ id: 'SAUCE-TC-0002' }]);
    expect(
      screen.getAllByRole('link', { name: 'SAUCE-TC-0003' }).map((link) => link.getAttribute('href')),
    ).toContain('https://octane.placeholder.invalid/test?id=4711');
  });

  it('checks a ticket without FA in Jira and explains a missing Octane', async () => {
    const fetchMock = mockApi(() =>
      answer(200, {
        ...detail,
        octaneLink: undefined,
        ticket: { ...detail.ticket, epic: undefined, requirements: [] },
        cases: [{ ...baseCase, status: 'reviewed' }],
      }),
    );
    render(<App />);
    expect(await screen.findByText(/belongs to no epic/)).toBeTruthy();
    expect(screen.getByText(/Octane is not set up/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Check the ticket with the analyst' }));
    await waitFor(() => expect(window.location.pathname).toBe('/ai'));
    expect(posted(fetchMock, '/api/chat')).toEqual([{ agent: 'check', input: 'SHOP-101' }]);
  });

  it('shows what Jira answered and asks for a ticket on /tickets', async () => {
    mockApi(() => answer(502, { error: 'Jira answered 404' }));
    render(<App />);
    expect(await screen.findByText('Jira answered 404')).toBeTruthy();
    act(() => navigate('/tickets'));
    fireEvent.click(await screen.findByRole('button', { name: 'My tickets' }));
    expect(window.location.pathname).toBe('/');
  });
});
