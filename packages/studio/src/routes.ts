import { useEffect, useState } from 'react';

/** A screen of the app; `phase` marks one that is announced but not built yet. */
export interface Route {
  path: string;
  title: string;
  /** One key that opens the screen with `g` + key, e.g. `g r` for results. */
  key: string;
  phase?: string;
  /** What the screen will do – shown on announced screens and in the command palette. */
  summary: string;
  /** The screen also shows the paths below its own, e.g. /docs/guide/ci. */
  nested?: boolean;
}

export interface Section {
  title: string;
  routes: Route[];
}

/** The navigation: the same sections as the terminal app's menu, plus quality management. */
export const sections: Section[] = [
  {
    title: 'Test',
    routes: [
      { path: '/', title: 'Home', key: 'h', summary: 'Last runs, trends and the state of the project' },
      {
        path: '/run',
        title: 'Run tests',
        key: 'r',

        summary: 'Pick browsers and tags, start a run and follow it live',
      },
      {
        path: '/results',
        title: 'Results',
        key: 'o',
        summary: 'The last run per stage, failed and flaky tests with their errors',
      },
      {
        path: '/tests',
        title: 'Test explorer',
        key: 't',

        summary: 'Projects, stages, files and tests as a tree – run, debug, open',
      },
    ],
  },
  {
    title: 'AI',
    routes: [
      {
        path: '/ai',
        title: 'AI assistant',
        key: 'a',

        summary:
          'Test analysis (requirements, test cases, Gherkin) and automation (plan, write, fix, review) with the COVA agents',
      },
    ],
  },
  {
    title: 'Quality',
    routes: [
      {
        path: '/library',
        title: 'Test library',
        key: 'l',
        summary: 'Reusable regression cases by capability, published to Octane',
      },
      {
        path: '/releases',
        title: 'Releases',
        key: 'e',
        summary: 'Scope and go/no-go per Jira fix version',
      },
      {
        path: '/traceability',
        title: 'Traceability',
        key: 'm',
        summary: 'Requirement → ticket → test case → spec → result',
      },
      {
        path: '/manual',
        title: 'Manual testing',
        key: 'u',
        summary: 'Manual cases of a release and their runs in Octane',
      },
    ],
  },
  {
    title: 'Tools',
    routes: [
      {
        path: '/setup',
        title: 'Check setup',
        key: 'k',

        summary: 'The checks of cova doctor --setup, with fixes',
      },
      {
        path: '/create',
        title: 'Create',
        key: 'n',

        summary: 'New project, stage or spec from a template',
      },
      {
        path: '/connections',
        title: 'Connections',
        key: 'c',
        summary: 'Jira, Octane, Jenkins and Confluence: addresses and your tokens',
      },
    ],
  },
  {
    title: 'Help',
    routes: [
      {
        path: '/docs',
        title: 'Docs',
        key: 'd',
        summary: 'The COVA guide, CLI reference and decisions',
        nested: true,
      },
    ],
  },
];

export const routes: Route[] = sections.flatMap((section) => section.routes);

/** The screen of a path; a `nested` screen also owns the paths below it, e.g. /docs/guide/ci. */
export function routeOf(path: string): Route | undefined {
  return routes.find(
    (route) => route.path === path || (route.nested === true && path.startsWith(`${route.path}/`)),
  );
}

const NAVIGATE = 'cova:navigate';

/** Goes to a screen without reloading the page. */
export function navigate(path: string): void {
  if (window.location.pathname + window.location.search !== path) {
    window.history.pushState(null, '', path);
    window.dispatchEvent(new Event(NAVIGATE));
  }
}

/** The path of the current screen; follows `navigate` and the browser's back and forward buttons. */
export function usePath(): string {
  return useLocation(() => window.location.pathname);
}

/** The query of the current screen, e.g. `?path=projects/…` of the file page. */
export function useSearch(): URLSearchParams {
  return new URLSearchParams(useLocation(() => window.location.search));
}

function useLocation(read: () => string): string {
  const [path, setPath] = useState(read);
  useEffect(() => {
    const update = () => setPath(read());
    window.addEventListener('popstate', update);
    window.addEventListener(NAVIGATE, update);
    return () => {
      window.removeEventListener('popstate', update);
      window.removeEventListener(NAVIGATE, update);
    };
  }, []);
  return path;
}
