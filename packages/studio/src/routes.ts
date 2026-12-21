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
  /** A screen that is not in the sidebar: the sidebar marks this entry instead, e.g. /run for /tests. */
  parent?: string;
}

export interface Section {
  title: string;
  routes: Route[];
  /** Folded at the foot of the sidebar until it is opened or holds the current screen. */
  collapsible?: boolean;
}

/**
 * The navigation, along the quality lifecycle: what I work on (Work), what we have (Library), what runs automated
 * (Automation). Set-up and help are folded away at the foot.
 */
export const sections: Section[] = [
  {
    title: 'Work',
    routes: [
      {
        path: '/',
        title: 'My tickets',
        key: 'h',
        summary:
          'Your Jira tickets with their business requirement and next step, the last run of the project',
      },
    ],
  },
  {
    title: 'Library',
    routes: [
      {
        path: '/library',
        title: 'Regression library',
        key: 'l',
        summary:
          'Reusable regression cases by capability, test cases and Gherkin with AI, published to Octane',
      },
    ],
  },
  {
    title: 'Automation',
    routes: [
      {
        path: '/run',
        title: 'Run tests',
        key: 'r',
        summary: 'Pick tests by tag or in the test tree, choose the stage and follow the run live',
      },
      {
        path: '/results',
        title: 'Results',
        key: 'o',
        summary: 'The last run per stage, the nightly Jenkins job, failed and flaky tests with their errors',
      },
      {
        path: '/ai',
        title: 'Agents',
        key: 'a',
        summary: 'The COVA agents: check a requirement, explore the app, plan, write, fix and review tests',
      },
    ],
  },
  {
    title: 'Settings & help',
    collapsible: true,
    routes: [
      {
        path: '/connections',
        title: 'Connections',
        key: 'c',
        summary: 'Jira, Octane, Jenkins and Confluence: addresses and your tokens',
      },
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
        path: '/docs',
        title: 'Docs',
        key: 'd',
        summary: 'The COVA guide, CLI reference and decisions',
        nested: true,
      },
    ],
  },
];

/**
 * Screens outside the sidebar, still found with Ctrl K and `g` + key. Releases, manual testing and traceability are
 * what Octane, the official record, already does – Studio links there instead.
 */
export const unlisted: Route[] = [
  {
    path: '/tickets',
    title: 'Ticket',
    key: 'i',
    parent: '/',
    nested: true,
    summary:
      'One ticket along the lifecycle: analyze the requirement, design test cases, publish them to Octane',
  },
  {
    path: '/tests',
    title: 'Test explorer',
    key: 't',
    parent: '/run',
    summary: 'Projects, stages, files and tests as a tree – run, debug, open',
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
];

export const routes: Route[] = [...sections.flatMap((section) => section.routes), ...unlisted];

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
