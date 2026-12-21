import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SyncStatus } from '../src/api';
import { App } from '../src/App';
import { splitFrontMatter } from '../src/components/FileView';
import { inline } from '../src/components/Markdown';
import { joinPath, openFile, repoPath } from '../src/files';

const report = 'projects/saucedemo/qa/sessions/2026-12-18-menu/report.md';
const content = `---
title: Menu
status: open
---

# Menu exploration

See the [plan](../../features/menu/plan.md) and ![shot](assets/menu.png).
`;

const synced: SyncStatus = {
  enabled: true,
  decided: true,
  state: 'synced',
  branch: 'tester/jane-doe',
  base: 'main',
  ahead: 2,
  pending: 0,
  outside: [],
  conflicts: [],
  lastSync: Date.now(),
  prUrl: 'https://bitbucket.org/team/cova/pull-requests/new?source=tester%2Fjane-doe&dest=main',
};

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

function mockApi(
  options: { sync?: SyncStatus; save?: (body: Record<string, unknown>) => Response } = {},
): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    if (url === '/api/session') {
      return answer(200, {
        version: '0.6.0',
        workspace: 'cova',
        root: '/cova',
        projects: [{ name: 'saucedemo' }],
        last: { project: 'saucedemo' },
      });
    }
    if (url.startsWith('/api/files?')) {
      const path = new URL(url, 'http://x').searchParams.get('path');
      return path === report
        ? answer(200, { path, content, hash: 'h1', editable: true })
        : answer(200, { path, content: 'name: x\n', hash: 'h2', editable: false });
    }
    if (url === '/api/files' && init?.method === 'POST') {
      return options.save?.(body) ?? answer(202, { path: report, hash: 'h2', problems: [] });
    }
    if (url === '/api/sync' && init?.method === 'POST') {
      return answer(202, { ...(options.sync ?? synced), state: 'synced' });
    }
    if (url === '/api/sync') {
      return answer(200, options.sync ?? synced);
    }
    if (url === '/api/sync/report') {
      return answer(200, { report: 'COVA Studio – sync report' });
    }
    if (url.startsWith('/api/projects/')) {
      return answer(200, []);
    }
    if (url === '/api/results' || url === '/api/agents') {
      return answer(200, []);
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
  vi.restoreAllMocks();
});

describe('paths in agent output', () => {
  it('recognises repository paths and resolves relative links', () => {
    expect(repoPath(report)).toBe(report);
    expect(repoPath(`./${report.replaceAll('/', '\\')}`)).toBe(report);
    expect(repoPath('projects/a/spec/web/cart.spec.ts')).toBeUndefined();
    expect(repoPath('projects/../secret.md')).toBeUndefined();
    expect(repoPath('/etc/passwd.md')).toBeUndefined();
    expect(joinPath(report, '../../features/menu/plan.md')).toBe(
      'projects/saucedemo/qa/features/menu/plan.md',
    );
    expect(joinPath(report, 'assets/menu.png')).toBe(
      'projects/saucedemo/qa/sessions/2026-12-18-menu/assets/menu.png',
    );
    expect(joinPath('a.md', '../../x.md')).toBeUndefined();
  });

  it('turns plain, backticked and linked paths into buttons that open the file', () => {
    const listener = vi.fn();
    window.addEventListener('cova:open-file', listener);
    render(
      <p>
        {inline(`1. Created the report: ${report}`)}
        {inline(
          'Run `/plan-tests projects/x/qa/a.md` then `projects/x/qa/b.md`, see [c](./projects/x/qa/c.md)',
        )}
        {inline('Docs: https://example.com and `npm test`')}
      </p>,
    );
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual([report, 'projects/x/qa/b.md', 'c']);
    fireEvent.click(buttons[0]!);
    expect((listener.mock.calls[0]![0] as CustomEvent<string>).detail).toBe(report);
    expect(screen.getByText('npm test').tagName).toBe('CODE');
    window.removeEventListener('cova:open-file', listener);
  });

  it('splits front matter from the Markdown', () => {
    expect(splitFrontMatter(content).front).toEqual([
      ['title', 'Menu'],
      ['status', 'open'],
    ]);
    expect(splitFrontMatter('# no front').front).toEqual([]);
  });
});

describe('file panel', () => {
  it('shows a report, edits and saves it', async () => {
    const fetchMock = mockApi();
    render(<App />);
    await screen.findByLabelText('Project');
    act(() => openFile(report));

    const panel = await screen.findByRole('complementary', { name: 'File' });
    expect(await within(panel).findByRole('heading', { name: 'Menu exploration' })).toBeTruthy();
    expect(within(panel).getByText('Menu')).toBeTruthy(); // front matter
    expect(within(panel).getByRole('img', { name: 'shot' }).getAttribute('src')).toBe(
      `/api/files/raw?${new URLSearchParams({ path: 'projects/saucedemo/qa/sessions/2026-12-18-menu/assets/menu.png' })}`,
    );

    fireEvent.click(within(panel).getByRole('button', { name: 'Edit' }));
    const editor = within(panel).getByRole('textbox', { name: `Edit ${report}` });
    fireEvent.change(editor, { target: { value: `${content}\nChecked.\n` } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));

    expect(await within(panel).findByText('Saved.')).toBeTruthy();
    const save = fetchMock.mock.calls.find(([url, init]) => url === '/api/files' && init?.method === 'POST');
    expect(JSON.parse(String(save![1]!.body))).toEqual({
      path: report,
      content: `${content}\nChecked.\n`,
      hash: 'h1',
    });

    fireEvent.click(within(panel).getByRole('button', { name: 'Close file' }));
    expect(screen.queryByRole('complementary', { name: 'File' })).toBeNull();
  });

  it('asks before overwriting a file an agent changed meanwhile', async () => {
    let calls = 0;
    const fetchMock = mockApi({
      save: () =>
        calls++ === 0
          ? answer(409, { error: 'changed', hash: 'h9' })
          : answer(202, { hash: 'h3', problems: [] }),
    });
    render(<App />);
    await screen.findByLabelText('Project');
    act(() => openFile(report));
    const panel = await screen.findByRole('complementary', { name: 'File' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Edit' }));
    fireEvent.change(within(panel).getByRole('textbox'), { target: { value: 'mine' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    expect(await within(panel).findByText(/changed while you edited it/)).toBeTruthy();
    fireEvent.click(within(panel).getByRole('button', { name: 'Keep my version' }));
    expect(await within(panel).findByText('Saved.')).toBeTruthy();
    expect(
      fetchMock.mock.calls.filter(([url, init]) => url === '/api/files' && init?.method === 'POST'),
    ).toHaveLength(2);
  });

  it('asks before unsaved changes are dropped', async () => {
    mockApi();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<App />);
    await screen.findByLabelText('Project');
    act(() => openFile(report));
    const panel = await screen.findByRole('complementary', { name: 'File' });
    fireEvent.click(await within(panel).findByRole('button', { name: 'Edit' }));
    fireEvent.change(within(panel).getByRole('textbox'), { target: { value: 'draft' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Close file' }));
    expect(confirm).toHaveBeenCalled();
    expect(screen.getByRole('complementary', { name: 'File' })).toBeTruthy();
  });

  it('opens a read-only file as a page', async () => {
    mockApi();
    window.history.replaceState(
      null,
      '',
      `/files?${new URLSearchParams({ path: 'projects/saucedemo/qa/pages/local/login.yml' })}`,
    );
    render(<App />);
    expect(await screen.findByText('name: x')).toBeTruthy();
    expect(screen.getByText(/Read only/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Edit' })).toBeNull();
  });
});

describe('sync badge', () => {
  it('shows the state, syncs on request and links the pull request', async () => {
    const fetchMock = mockApi();
    render(<App />);
    const badge = await screen.findByRole('button', { name: 'Sync: Synced' });
    fireEvent.click(badge);
    const popover = screen.getByRole('dialog', { name: 'Sync' });
    expect(within(popover).getByText('tester/jane-doe')).toBeTruthy();
    expect(within(popover).getByRole('link', { name: 'Share for review' }).getAttribute('href')).toBe(
      synced.prUrl,
    );
    fireEvent.click(within(popover).getByRole('button', { name: 'Sync now' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/sync',
        expect.objectContaining({ body: '{"action":"sync"}' }),
      ),
    );
  });

  it('offers to turn sync on', async () => {
    const fetchMock = mockApi({
      sync: { ...synced, enabled: false, state: 'off', branch: undefined, prUrl: undefined },
    });
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Sync: Sync off' }));
    fireEvent.click(screen.getByRole('button', { name: 'Keep my work synced' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/sync',
        expect.objectContaining({ body: '{"action":"enable"}' }),
      ),
    );
  });

  it('shows a banner when sync is paused by a conflict', async () => {
    mockApi({
      sync: {
        ...synced,
        state: 'paused',
        conflicts: [report],
        message: 'You and a colleague changed the same file.',
      },
    });
    render(<App />);
    const banner = await screen.findByRole('alert');
    expect(within(banner).getByText(/changed the same file/)).toBeTruthy();
    expect(within(banner).getByRole('button', { name: report })).toBeTruthy();
    Object.assign(navigator, { clipboard: { writeText: vi.fn(async () => {}) } });
    fireEvent.click(within(banner).getByRole('button', { name: 'Copy report for a developer' }));
    expect(await within(banner).findByText(/Report copied/)).toBeTruthy();
  });
});
