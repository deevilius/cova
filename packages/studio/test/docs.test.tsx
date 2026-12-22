import { act, cleanup, fireEvent, render, screen, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../src/App';
import { DocMarkdown } from '../src/components/DocMarkdown';
import { forgetSetupChecks } from '../src/useFirstSteps';
import {
  docImages,
  docPage,
  docPages,
  docPathOfTopic,
  docsNav,
  type DocNavItem,
  headingId,
  resolveDocImage,
  resolveDocLink,
  slugOfPath,
  splitContainers,
} from '../src/docs/content';
import { navigate, routeOf } from '../src/routes';

function answer(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

const service = (name: string, configured: boolean) => ({
  service: name,
  title: name,
  purpose: '',
  fields: [],
  secret: { variable: 'X', label: 'Token', help: '', set: configured },
  configured,
});

function mockApi(doctor: unknown, connections: unknown, sync?: unknown) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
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
            name: 'local',
            default: true,
            baseUrl: 'https://www.saucedemo.com/',
            apiUrl: 'https://www.saucedemo.com/',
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
    if (url.startsWith('/api/projects/saucedemo/doctor')) {
      return answer(200, doctor);
    }
    if (url === '/api/connections') {
      return answer(200, connections);
    }
    if (url === '/api/sync' && sync) {
      return answer(200, sync);
    }
    if (url === '/api/results') {
      return answer(200, []);
    }
    return answer(404, { error: 'nope' });
  });
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

const allConnections = {
  services: ['jira', 'octane', 'jenkins', 'confluence'].map((name) => service(name, true)),
  store: { kind: 'file' },
  settingsFile: 'x',
};

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
  forgetSetupChecks();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function flatten(items: DocNavItem[]): DocNavItem[] {
  return items.flatMap((item) => [item, ...flatten(item.children ?? [])]);
}

describe('docs content', () => {
  it('bundles the user docs, without the API reference', () => {
    expect(docPage('guide/quick-start')?.title).toBe('Quick start');
    expect(docPage('cli')).toBeTruthy();
    expect(docPage('changelog')).toBeTruthy();
    expect(docPage('decisions')?.index).toBe(true);
    expect(docPage('decisions/0003-local-web-app')).toBeTruthy();
    expect(docPages.some((page) => page.slug.startsWith('api'))).toBe(false);
    expect(Object.keys(docImages)).toContain('guide/images/architecture.svg');
  });

  it('has every page in the navigation and every navigation entry as a page', () => {
    const nav = docsNav.flatMap((group) => flatten(group.items)).map((item) => item.slug);
    for (const slug of nav) {
      expect(docPage(slug), slug).toBeTruthy();
    }
    expect(docPages.map((page) => page.slug).filter((slug) => !nav.includes(slug))).toEqual([]);
  });

  it('resolves links like VitePress', () => {
    expect(resolveDocLink('./learning-path', 'guide/quick-start')).toMatchObject({
      kind: 'page',
      path: '/docs/guide/learning-path',
    });
    expect(resolveDocLink('test-library.md#capabilities-yml', 'guide/releases')).toMatchObject({
      kind: 'page',
      slug: 'guide/test-library',
      path: '/docs/guide/test-library#capabilities-yml',
    });
    expect(resolveDocLink('../decisions/0003-local-web-app.md', 'guide/studio')).toMatchObject({
      kind: 'page',
      slug: 'decisions/0003-local-web-app',
    });
    expect(resolveDocLink('./0002-qa-artifact-layout.md', 'decisions')).toMatchObject({
      kind: 'page',
      slug: 'decisions/0002-qa-artifact-layout',
    });
    expect(resolveDocLink('../decisions/index.md', 'guide/studio')).toMatchObject({ slug: 'decisions' });
    expect(resolveDocLink('/guide/ci', 'cli')).toMatchObject({ slug: 'guide/ci' });
    expect(resolveDocLink('#secrets', 'guide/ci')).toEqual({ kind: 'anchor', hash: 'secrets' });
    expect(resolveDocLink('https://zod.dev', 'guide/api')).toEqual({
      kind: 'external',
      href: 'https://zod.dev',
    });
    expect(resolveDocLink('/api/', 'guide/api')).toMatchObject({ kind: 'elsewhere', missing: false });
    expect(resolveDocLink('./nowhere', 'guide/api')).toMatchObject({ kind: 'elsewhere', missing: true });
    expect(resolveDocImage('./images/architecture.svg', 'guide/quick-start')).toBe(
      docImages['guide/images/architecture.svg'],
    );
  });

  it('has no broken link between pages', () => {
    const broken: string[] = [];
    for (const page of docPages) {
      const text = page.markdown.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
      for (const [, href] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
        if (/\.(svg|png)$/.test(href!)) {
          if (!resolveDocImage(href!, page.slug)) broken.push(`${page.slug} → ${href} (image not bundled)`);
          continue;
        }
        const link = resolveDocLink(href!, page.slug);
        if (link.kind === 'elsewhere' && link.missing) {
          broken.push(`${page.slug} → ${href}`);
        }
        if (link.kind === 'page' && link.hash) {
          const target = docPage(link.slug)!.markdown;
          const ids = [...target.matchAll(/^#{1,6}\s+(.+)$/gm)].map((match) =>
            headingId(match[1]!.replace(/`/g, '')),
          );
          if (!ids.includes(link.hash)) {
            broken.push(`${page.slug} → ${href} (no such heading)`);
          }
        }
      }
    }
    expect(broken).toEqual([]);
  });

  it('makes heading ids and maps paths and topics', () => {
    expect(headingId('Exploring the application with cova browser')).toBe(
      'exploring-the-application-with-cova-browser',
    );
    expect(headingId('Changed in 0.6')).toBe('changed-in-0-6');
    expect(headingId('1. Install (once)')).toBe('_1-install-once');
    expect(slugOfPath('/docs')).toBe('guide/quick-start');
    expect(slugOfPath('/docs/guide/ci')).toBe('guide/ci');
    expect(docPathOfTopic('secrets')).toBe('/docs/guide/environments#secrets');
    expect(docPathOfTopic('test-library')).toBe('/docs/guide/test-library');
    expect(docPathOfTopic('reference')).toBeUndefined();
    expect(routeOf('/docs/guide/ci')?.path).toBe('/docs');
    expect(routeOf('/docsx')).toBeUndefined();
  });

  it('splits the VitePress containers, but not inside code', () => {
    const segments = splitContainers(
      [
        'Intro',
        '::: tip Boot sequence',
        'Install',
        ':::',
        '```',
        '::: warning',
        '```',
        '::: details',
        'x',
        ':::',
      ].join('\n'),
    );
    expect(segments.map((segment) => [segment.kind, segment.type, segment.title])).toEqual([
      ['markdown', undefined, undefined],
      ['container', 'tip', 'Boot sequence'],
      ['markdown', undefined, undefined],
      ['container', 'details', 'Details'],
    ]);
    expect(segments[2]!.text).toContain('::: warning');
  });
});

describe('docs rendering', () => {
  it('renders tables, containers, images and links that stay in Studio', () => {
    render(
      <DocMarkdown
        slug="guide/quick-start"
        markdown={[
          '# Title',
          '',
          '| a | b |',
          '| - | - |',
          '| 1 | 2 |',
          '',
          '::: warning Careful',
          'Mind the [glossary](./glossary).',
          ':::',
          '',
          '::: details Solution',
          'Hidden',
          ':::',
          '',
          '![Architecture](./images/architecture.svg) [API](/api/) [web](https://example.com)',
          '',
          'Press <kbd>Ctrl</kbd>+<kbd>C</kbd>.',
        ].join('\n')}
      />,
    );
    expect(screen.getByRole('heading', { name: 'Title', level: 1 }).id).toBe('title');
    expect(screen.getByRole('table')).toBeTruthy();
    expect(screen.getByText('Careful').closest('aside')?.className).toContain('warning');
    expect(screen.getByText('Solution').closest('details')).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Architecture' })).toBeTruthy();
    expect(screen.getByText('API').getAttribute('title')).toContain('cova docs');
    expect(screen.getByRole('link', { name: 'web' }).getAttribute('target')).toBe('_blank');
    expect(screen.getByText('Ctrl').tagName).toBe('KBD');
    fireEvent.click(screen.getByRole('link', { name: 'glossary' }));
    expect(window.location.pathname).toBe('/docs/guide/glossary');
  });

  it('opens the docs screen from the sidebar and follows the table of contents', async () => {
    mockApi({ items: [], problems: 0, warnings: 0 }, allConnections);
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: /Settings & help/ }));
    const docsLink = screen.getByRole('link', { name: /^Docs/ });
    fireEvent.click(docsLink);
    expect(window.location.pathname).toBe('/docs');
    expect(await screen.findByRole('heading', { name: 'Quick start', level: 1 })).toBeTruthy();
    await waitFor(() => expect(document.title).toBe('Quick start · Docs · COVA Studio'));

    const toc = screen.getByRole('navigation', { name: 'Docs' });
    fireEvent.click(within(toc).getByRole('link', { name: 'Decisions (ADRs)' }));
    expect(window.location.pathname).toBe('/docs/decisions');
    expect(within(toc).getByRole('link', { name: /local web app/i })).toBeTruthy();
    expect(screen.getByRole('link', { name: /^Docs/ }).getAttribute('aria-current')).toBe('page');

    act(() => navigate('/docs/nowhere'));
    expect(await screen.findByRole('heading', { name: 'Page not found' })).toBeTruthy();
  });
});

describe('getting started', () => {
  const sync = {
    enabled: true,
    decided: true,
    state: 'synced',
    base: 'main',
    ahead: 0,
    conflicts: [],
    outside: [],
  };
  const someConnections = {
    ...allConnections,
    services: allConnections.services.map((s, i) => ({ ...s, configured: i < 2 })),
  };

  it('ticks the first steps from the real state and links into the docs', async () => {
    mockApi({ items: [], problems: 0, warnings: 2 }, allConnections, sync);
    window.history.replaceState(null, '', '/start');
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Welcome to COVA Studio' })).toBeTruthy();
    expect(screen.getByText('COVA · Comdirect Validation Engine')).toBeTruthy();
    expect(await screen.findByText('no problems, 2 warnings')).toBeTruthy();
    expect(await screen.findByText('4 of 4 configured')).toBeTruthy();
    expect(await screen.findByText('sync is on')).toBeTruthy();
    expect(screen.getAllByLabelText('done')).toHaveLength(3);
    expect(screen.getByText('3 of 3')).toBeTruthy();

    const links = screen.getByRole('navigation', { name: 'Documentation' });
    fireEvent.click(within(links).getByRole('link', { name: /^CLI/ }));
    expect(window.location.pathname).toBe('/docs/cli');
  });

  it('asks about Git there and points to setup and connections while something is missing', async () => {
    const fetchMock = mockApi({ items: [], problems: 2, warnings: 0 }, someConnections, {
      ...sync,
      enabled: false,
      decided: false,
      state: 'off',
    });
    window.history.replaceState(null, '', '/start');
    render(<App />);
    expect(await screen.findByText('2 problems')).toBeTruthy();
    expect(await screen.findByText('2 of 4 configured')).toBeTruthy();
    expect(screen.queryByRole('dialog', { name: 'Sync' })).toBeNull();
    fireEvent.click(await screen.findByRole('button', { name: 'I use Git myself' }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/sync',
        expect.objectContaining({ body: '{"action":"disable"}' }),
      ),
    );
    fireEvent.click(
      within(screen.getByRole('region', { name: 'First steps' })).getByRole('button', {
        name: 'Check setup',
      }),
    );
    expect(window.location.pathname).toBe('/setup');
  });

  it('hints at open steps on Home until they are done or the hint is hidden', async () => {
    mockApi({ items: [], problems: 2, warnings: 0 }, someConnections, sync);
    const first = render(<App />);
    expect(await screen.findByText('2 steps still open.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Getting started' }));
    expect(window.location.pathname).toBe('/start');
    act(() => navigate('/'));
    fireEvent.click(await screen.findByRole('button', { name: 'Hide the setup hint' }));
    expect(screen.queryByText('Setup not finished')).toBeNull();

    first.unmount();
    render(<App />);
    await screen.findByRole('region', { name: 'Overview' });
    expect(screen.queryByText('Setup not finished')).toBeNull();
  });

  it('stays quiet when the checks fail', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes('doctor') || url === '/api/connections') {
          return answer(500, { error: 'down' });
        }
        return fallback(url);
      }),
    );
    window.history.replaceState(null, '', '/start');
    render(<App />);
    expect(await screen.findByText('could not check: down')).toBeTruthy();
    expect(await screen.findByText('could not read: down')).toBeTruthy();
  });
});

async function fallback(url: string): Promise<Response> {
  if (url === '/api/session') {
    return answer(200, {
      version: '0.6.0',
      workspace: 'cova',
      root: '/cova',
      projects: [{ name: 'saucedemo' }],
      last: { project: 'saucedemo' },
    });
  }
  if (url === '/api/results') {
    return answer(200, []);
  }
  if (url.endsWith('/stages')) {
    return answer(200, { stages: [] });
  }
  return answer(404, { error: 'nope' });
}
