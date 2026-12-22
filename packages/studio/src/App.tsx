import { lazy, Suspense, useCallback, useEffect, useState } from 'react';

import { CommandPalette } from './components/CommandPalette';
import { Shell } from './components/Shell';
import { navigate, routeOf, routes, usePath, useSearch } from './routes';
import { Home } from './screens/Home';
import { NotFound, Planned, SignedOut } from './screens/Planned';
import { ChatProvider } from './chat';
import { FileView } from './components/FilePanel';
import { FilesProvider } from './files';
import { SyncProvider } from './sync';
import { SessionProvider, useSessionState } from './session';
import { TaskProvider } from './task';

// The start page loads with the app; every other screen is its own chunk, loaded when it is first opened.
const Assistant = lazy(() => import('./screens/Assistant').then((module) => ({ default: module.Assistant })));
const Connections = lazy(() =>
  import('./screens/Connections').then((module) => ({ default: module.Connections })),
);
const Create = lazy(() => import('./screens/Create').then((module) => ({ default: module.Create })));
const Docs = lazy(() => import('./screens/Docs').then((module) => ({ default: module.Docs })));
const Insights = lazy(() => import('./screens/Insights').then((module) => ({ default: module.Insights })));
const Library = lazy(() => import('./screens/Library').then((module) => ({ default: module.Library })));
const Results = lazy(() => import('./screens/Results').then((module) => ({ default: module.Results })));
const Run = lazy(() => import('./screens/Run').then((module) => ({ default: module.Run })));
const Setup = lazy(() => import('./screens/Setup').then((module) => ({ default: module.Setup })));
const Start = lazy(() => import('./screens/Start').then((module) => ({ default: module.Start })));
const Tests = lazy(() => import('./screens/Tests').then((module) => ({ default: module.Tests })));
const Ticket = lazy(() => import('./screens/Ticket').then((module) => ({ default: module.Ticket })));

type Theme = 'light' | 'dark';

function initialTheme(): Theme {
  const saved = window.localStorage.getItem('cova-studio:theme');
  if (saved === 'light' || saved === 'dark') {
    return saved;
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)
  );
}

/** Keyboard: Ctrl+K opens the palette, `g` then a screen's key goes there (like the letters of the terminal menu). */
function useShortcuts(openPalette: () => void): void {
  useEffect(() => {
    let pendingG = false;
    let timer: number | undefined;
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        openPalette();
        return;
      }
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (pendingG) {
        pendingG = false;
        window.clearTimeout(timer);
        const route = routes.find((candidate) => candidate.key === event.key);
        if (route) {
          navigate(route.path);
        }
      } else if (event.key === 'g') {
        pendingG = true;
        timer = window.setTimeout(() => (pendingG = false), 1200);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openPalette]);
}

/** A file of the repository as a page: /files?path=projects/… */
function FilePage() {
  const file = useSearch().get('path');
  return file ? (
    <div className="screen">
      <FileView path={file} page />
    </div>
  ) : (
    <NotFound path="/files" />
  );
}

function Screen({ path }: { path: string }) {
  return (
    <Suspense fallback={<div className="screen muted">Loading…</div>}>
      <ScreenOf path={path} />
    </Suspense>
  );
}

function ScreenOf({ path }: { path: string }) {
  if (path === '/files') {
    return <FilePage />;
  }
  const route = routeOf(path);
  if (!route) {
    return <NotFound path={path} />;
  }
  if (route.phase) {
    return <Planned route={route} />;
  }
  switch (route.path) {
    case '/docs':
      return <Docs path={path} />;
    case '/run':
      return <Run />;
    case '/results':
      return <Results />;
    case '/tests':
      return <Tests />;
    case '/start':
      return <Start />;
    case '/setup':
      return <Setup />;
    case '/create':
      return <Create />;
    case '/ai':
      return <Assistant />;
    case '/library':
      return <Library />;
    case '/insights':
      return <Insights />;
    case '/connections':
      return <Connections />;
    case '/tickets':
      return <Ticket path={path} />;
    default:
      return <Home />;
  }
}

export function App() {
  const state = useSessionState();
  const path = usePath();
  const [theme, setTheme] = useState<Theme>(initialTheme);
  const [palette, setPalette] = useState(false);
  const openPalette = useCallback(() => setPalette(true), []);
  useShortcuts(openPalette);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    window.localStorage.setItem('cova-studio:theme', theme);
  }, [theme]);

  useEffect(() => {
    if (routeOf(path)?.path === '/docs') {
      return; // the docs screen names its page
    }
    const title = routeOf(path)?.title;
    document.title = title && path !== '/' ? `${title} · COVA Studio` : 'COVA Studio';
  }, [path]);

  if (state.status === 'loading') {
    return <div className="center-card muted">Loading COVA Studio…</div>;
  }
  if (state.status === 'signed-out') {
    return <SignedOut message={state.message} />;
  }
  if (state.status === 'error') {
    return (
      <div className="center-card">
        <h1>COVA Studio</h1>
        <p className="error">{state.message}</p>
        <p className="muted">Is “cova app” still running? Start it again and open the link it prints.</p>
      </div>
    );
  }

  return (
    <SessionProvider session={state.session}>
      <TaskProvider>
        <ChatProvider>
          <SyncProvider>
            <FilesProvider>
              <Shell
                path={path}
                theme={theme}
                onToggleTheme={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
                onOpenPalette={openPalette}
              >
                <Screen path={path} />
              </Shell>
              <CommandPalette open={palette} onClose={() => setPalette(false)} />
            </FilesProvider>
          </SyncProvider>
        </ChatProvider>
      </TaskProvider>
    </SessionProvider>
  );
}
