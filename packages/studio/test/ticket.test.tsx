import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { TicketDetail } from '../src/api';
import { App } from '../src/App';
import { navigate } from '../src/routes';
import { ticketKey } from '../src/screens/Ticket';
import { designSource } from '../src/screens/ticket/prompts';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const baseCase: TicketDetail['cases'][number] = {
  id: 'SAUCE-TC-0001',
  title: 'A customer can pay by invoice',
  domain: 'shop',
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
  usesOctane: true,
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
    progress: { cases: 3, drafts: 0, inOctane: 1, forOctane: 3, automated: 0 },
  },
  clarified: false,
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
  automation: [
    { id: 'SAUCE-TC-0001', score: 5, reasons: ['regression +3', 'priority high +2'], suggested: true },
    {
      id: 'SAUCE-TC-0002',
      score: 5,
      reasons: ['regression +3', 'priority high +2'],
      excluded: 'needs something outside the browser ("TAN")',
      suggested: false,
    },
    { id: 'SAUCE-TC-0003', score: 5, reasons: [], excluded: 'already automated', suggested: false },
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
      return answer(200, {
        stages: [
          {
            project: 'saucedemo',
            name: 'test02',
            default: true,
            baseUrl: 'https://test02.placeholder.invalid/',
            apiUrl: 'https://test02.placeholder.invalid/',
            roles: [],
            onlyTags: [],
            excludeTags: [],
            production: false,
            ai: 'auto',
            placeholder: false,
          },
        ],
      });
    }
    if (url === '/api/projects/saucedemo/runs' && method === 'POST') {
      return answer(200, {
        id: 1,
        kind: 'run',
        project: 'saucedemo',
        title: 'Run saucedemo · test02',
        startedAt: 1,
      });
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
      { agent: 'check', input: 'https://wiki.placeholder.invalid/pages/1', ticket: 'SHOP-101' },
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
    const publish = screen.getByRole('button', { name: 'Choose the cases to publish' });
    expect((publish as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(within(list).getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Publish 1 case to Octane' }));
    expect(await screen.findByText('SAUCE-TC-0002: created in Octane')).toBeTruthy();
    expect(posted(fetchMock, '/api/projects/saucedemo/library/publish')).toEqual([{ id: 'SAUCE-TC-0002' }]);
    expect(
      screen.getAllByRole('link', { name: 'SAUCE-TC-0003' }).map((link) => link.getAttribute('href')),
    ).toContain('https://octane.placeholder.invalid/test?id=4711');
  });

  it('skips the Octane step when no case of the ticket belongs in Octane', async () => {
    mockApi(() =>
      answer(200, {
        ...detail,
        ticket: {
          ...detail.ticket,
          progress: { cases: 3, drafts: 0, inOctane: 0, forOctane: 0, automated: 1 },
        },
        cases: detail.cases.map((testCase) => ({ ...testCase, usesOctane: false })),
      }),
    );
    render(<App />);
    expect(await screen.findByRole('heading', { name: '3 Automate a selection' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: '4 Verify' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: /Publish/ })).toBeNull();
  });

  it('suggests cases to automate, lets the tester choose and plans them', async () => {
    const fetchMock = mockApi();
    render(<App />);
    const table = await screen.findByRole('table', { name: 'Automation suggestions' });
    const first = within(table).getByRole('checkbox', { name: 'Automate SAUCE-TC-0001' }) as HTMLInputElement;
    const second = within(table).getByRole('checkbox', {
      name: 'Automate SAUCE-TC-0002',
    }) as HTMLInputElement;
    const third = within(table).getByRole('checkbox', { name: 'Automate SAUCE-TC-0003' }) as HTMLInputElement;
    expect([first.checked, second.checked, third.checked]).toEqual([true, false, false]);
    expect(third.disabled).toBe(true);
    expect(within(table).getByText('needs something outside the browser ("TAN")')).toBeTruthy();
    expect(within(table).getAllByText('regression +3 · priority high +2')).toHaveLength(1);
    fireEvent.click(second); // the tester decides
    fireEvent.click(screen.getByRole('button', { name: 'Plan the automation of 2 cases' }));
    await waitFor(() => expect(window.location.pathname).toBe('/ai'));
    const [body] = posted(fetchMock, '/api/chat');
    expect(body).toMatchObject({ agent: 'plan', project: 'saucedemo' });
    expect(body!.input).toContain(
      '- SAUCE-TC-0001 A customer can pay by invoice – projects/saucedemo/qa/library/checkout/SAUCE-TC-0001.md',
    );
    expect(body!.input).toContain('SAUCE-TC-0002');
    expect(body!.input).not.toContain('SAUCE-TC-0003');
    expect(body!.input).toContain("testCase('<id>')");
  });

  it('runs the specs of the ticket on the stage of the session', async () => {
    const fetchMock = mockApi();
    render(<App />);
    const run = await screen.findByRole('button', { name: 'Run 1 spec on test02' });
    expect(screen.getByText(/not run here yet/)).toBeTruthy();
    fireEvent.click(run);
    await waitFor(() => expect(posted(fetchMock, '/api/projects/saucedemo/runs')).toHaveLength(1));
    expect(posted(fetchMock, '/api/projects/saucedemo/runs')[0]).toMatchObject({
      stage: 'test02',
      targets: ['spec/web/checkout.spec.ts'],
    });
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
    expect(posted(fetchMock, '/api/chat')).toEqual([
      { agent: 'check', input: 'SHOP-101', ticket: 'SHOP-101' },
    ]);
  });

  it('leads to the connection when Jira is not connected yet', async () => {
    mockApi(() => answer(409, { error: 'Jira is not connected yet: Address is missing.', connect: 'jira' }));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Connect Jira' }));
    expect(window.location.pathname + window.location.search).toBe('/connections?service=jira');
  });

  it('scrolls to the step of the address', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = function (this: Element) {
      scrolled(this.getAttribute('aria-labelledby'));
    };
    mockApi();
    window.history.replaceState(null, '', '/tickets/SHOP-101?step=automate');
    render(<App />);
    await waitFor(() => expect(scrolled).toHaveBeenCalledWith('step-automate'));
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
