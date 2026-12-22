import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { FailedTest, Insights } from '../src/api';
import { App } from '../src/App';
import { FailureAnalysis } from '../src/components/FailureAnalysis';

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const TEST = 'spec/web/cart.spec.ts#adds a product';
const info: Insights = {
  project: 'shop',
  metrics: { cases: 4, automated: 3, regression: 4, capabilities: 2, covered: 1, tests: 10, unstable: 1 },
  domains: [{ name: 'shop', title: 'Shop', capabilities: 2, covered: 1, cases: 4, automated: 3 }],
  unstable: [
    { test: TEST, stage: 'int', outcomes: 'plfe', last: Date.now(), flaky: 1, changes: 1, rate: 0.5 },
  ],
  quarantine: [
    { test: 'spec/web/old.spec.ts#old one', reason: 'slow stage', until: '2020-01-01', jira: 'SHOP-9' },
  ],
  care: {
    duplicates: [
      {
        first: { id: 'SHOP-TC-0001', title: 'Add' },
        second: { id: 'SHOP-TC-0002', title: 'Add one' },
        similarity: 0.8,
      },
    ],
    outdated: [{ id: 'SHOP-TC-0003', title: 'Old', days: 400 }],
    unexecuted: [{ id: 'SHOP-TC-0004', title: 'Never ran' }],
    uncovered: [{ capability: 'checkout', title: 'Checkout', domain: 'shop' }],
  },
};

let posted: unknown[];
function mockApi(insights: () => Response) {
  posted = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((url: string, init: RequestInit = {}) => {
      if (url === '/api/session') {
        return Promise.resolve(
          answer(200, { version: '1', workspace: 'w', root: '/w', projects: [{ name: 'shop' }], last: {} }),
        );
      }
      if (url.endsWith('/quarantine')) {
        const body = JSON.parse(init.body as string) as { test: string; release?: true };
        posted.push(body);
        const quarantine = body.release
          ? []
          : [...info.quarantine, { test: body.test, reason: 'late', until: '2099-01-01' }];
        return Promise.resolve(answer(202, { ...info, quarantine }));
      }
      return Promise.resolve(url.endsWith('/insights') ? insights() : answer(404, { error: 'not here' }));
    }),
  );
}

beforeEach(() => window.history.replaceState(null, '', '/insights'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Insights', () => {
  it('shows the numbers, the unstable tests and what the library needs', async () => {
    mockApi(() => answer(200, info));
    render(<App />);
    const metrics = await screen.findByRole('region', { name: 'Metrics' });
    expect(metrics.textContent).toContain('75 %');
    expect(metrics.textContent).toContain('1 of 2');
    const unstable = screen.getByRole('region', { name: 'Unstable tests' });
    expect(within(unstable).getByRole('img', { name: '4 runs: 1 passed, 1 flaky, 1 failed' })).toBeTruthy();
    expect(unstable.textContent).toContain('ended on 2020-01-01');
    const care = screen.getByRole('region', { name: 'Library care' });
    expect(care.textContent).toContain('80 % the same');
    expect(care.textContent).toContain('13 months');
    fireEvent.click(within(care).getByRole('link', { name: /SHOP-TC-0004/ }));
    expect(window.location.pathname + window.location.search).toBe('/library?case=SHOP-TC-0004');
  });

  it('puts a test into quarantine and back', async () => {
    mockApi(() => answer(200, info));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Quarantine …' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Quarantine …' }));
    const submit = screen.getByRole('button', { name: 'Take it out of the runs' });
    expect((submit as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Why is it unstable?'), { target: { value: 'late' } });
    fireEvent.change(screen.getByLabelText('For how long?'), { target: { value: '7' } });
    fireEvent.change(screen.getByLabelText(/^Ticket/), { target: { value: 'shop-12' } });
    fireEvent.click(submit);
    expect(await screen.findByText('in quarantine')).toBeTruthy();
    fireEvent.click(screen.getAllByRole('button', { name: 'Run it again' })[1]!);
    await waitFor(() => expect(screen.queryByText('In quarantine')).toBeNull());
    expect(posted).toEqual([
      { test: TEST, reason: 'late', days: 7, jira: 'SHOP-12' },
      { test: TEST, release: true },
    ]);
  });

  it('says so when there is nothing to do, or nothing to show', async () => {
    const care = { duplicates: [], outdated: [], unexecuted: [], uncovered: [] };
    mockApi(() =>
      answer(200, {
        ...info,
        metrics: { ...info.metrics, tests: 0 },
        domains: [],
        unstable: [],
        quarantine: [],
        care,
      }),
    );
    render(<App />);
    expect(await screen.findByText(/No unstable test/)).toBeTruthy();
    expect(screen.getByText(/Possible duplicates: none/)).toBeTruthy();
    cleanup();
    mockApi(() => answer(400, { error: 'qa/quarantine.json is not valid JSON' }));
    render(<App />);
    expect(await screen.findByText('qa/quarantine.json is not valid JSON')).toBeTruthy();
  });
});

describe('FailureAnalysis', () => {
  const test: FailedTest = {
    title: 'adds a product',
    location: 'web/cart.spec.ts:9',
    project: 'int-chromium',
    error: 'boom',
    verdict: { kind: 'environment', reason: 'The stage did not answer.' },
    draft: { summary: '[int] adds a product', description: 'h3. Actual result' },
  };
  it('says who has to act and copies the draft', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    render(<FailureAnalysis test={test} />);
    expect(screen.getByText('Probably: environment.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy title' }));
    expect(await screen.findByText('Title copied.')).toBeTruthy();
    writeText.mockRejectedValue(new Error('denied'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy description' }));
    expect(await screen.findByText(/does not allow copying/)).toBeTruthy();
    expect(writeText.mock.calls).toEqual([['[int] adds a product'], ['h3. Actual result']]);
  });
});
