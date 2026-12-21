import { useCallback, useEffect, useState } from 'react';

import { CommandPalette } from './components/CommandPalette';
import { Shell } from './components/Shell';
import { navigate, routeOf, routes, usePath, useSearch } from './routes';
import { Home } from './screens/Home';
import { NotFound, Planned, SignedOut } from './screens/Planned';
import { ChatProvider } from './chat';
import { FileView } from './components/FileView';
import { FilesProvider } from './files';
import { SyncProvider } from './sync';
import { Assistant } from './screens/Assistant';
import { Connections } from './screens/Connections';
import { Create } from './screens/Create';
import { Docs } from './screens/Docs';
import { Library } from './screens/Library';
import { Manual } from './screens/Manual';
import { Releases } from './screens/Releases';
import { Results } from './screens/Results';
import { Run } from './screens/Run';
import { Setup } from './screens/Setup';
import { Tests } from './screens/Tests';
import { Ticket } from './screens/Ticket';
import { Traceability } from './screens/Traceability';
import { SessionProvider, useSessionState } from './session';
import { TaskProvider } from './task';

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
    case '/setup':
      return <Setup />;
    case '/create':
      return <Create />;
    case '/ai':
      return <Assistant />;
    case '/library':
      return <Library />;
    case '/releases':
      return <Releases />;
    case '/traceability':
      return <Traceability />;
    case '/manual':
      return <Manual />;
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
