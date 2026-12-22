import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App';

const answer = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Studio, real or in the practice mode; `start` answers the click on "Start practice mode". */
function studio({ practice, start }: { practice?: true; start?: () => Response } = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/session') {
      return answer(200, {
        version: '1',
        workspace: 'cova',
        root: '/cova',
        projects: [{ name: 'demo' }],
        last: {},
        ...(practice ? { practice } : {}),
      });
    }
    if (url === '/api/practice/start' && start) {
      return start();
    }
    return url === '/api/practice/end'
      ? answer(200, { ended: true })
      : url.endsWith('/stages')
        ? answer(200, { stages: [] })
        : answer(404, { error: 'nope' });
  });
  vi.stubGlobal('fetch', fetchMock);
  render(<App />);
  return fetchMock;
}

beforeEach(() => window.history.replaceState(null, '', '/start'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const click = async () => fireEvent.click(await screen.findByRole('button', { name: 'Start practice mode' }));

describe('the practice mode in Studio', () => {
  it('opens in its own window from Getting started', async () => {
    studio({ start: () => answer(200, {}) });
    await click();
    expect(await screen.findByText('It is open in its own window.')).toBeTruthy();
  });

  it('gives the link when Studio opens no windows, and says why it did not start', async () => {
    let result = answer(400, { error: 'no demo project' });
    studio({ start: () => result });
    await click();
    expect(await screen.findByText('no demo project')).toBeTruthy();
    result = answer(200, { loginUrl: 'http://127.0.0.1:1/?token=t' });
    await click();
    const link = await screen.findByRole('link', { name: 'Open the practice mode' });
    expect(link.getAttribute('href')).toBe('http://127.0.0.1:1/?token=t');
  });

  it('can be ended, but not started again, in the practice mode itself', async () => {
    const fetchMock = studio({ practice: true });
    fireEvent.click(await screen.findByRole('button', { name: 'End practice' }));
    await vi.waitFor(() =>
      expect(fetchMock.mock.calls.some(([url]) => String(url) === '/api/practice/end')).toBe(true),
    );
    expect(screen.queryByRole('button', { name: 'Start practice mode' })).toBeNull();
  });
});
