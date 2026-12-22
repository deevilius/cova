import { type ReactNode, useEffect, useState } from 'react';

import { navigate, routeOf, type Section, sections } from '../routes';
import { useSession } from '../session';
import { useChat } from '../chat';
import { useServerGone } from '../events';
import { useTasks } from '../task';
import { FilePanel } from './FilePanel';
import { Logo } from './Logo';
import { EndPractice } from './PracticeMode';
import { StagePicker } from './StagePicker';
import { SyncBadge, SyncBanner } from './SyncBadge';

/** Sidebar with the sections, header with project and stage, the screen in between. */
export function Shell({
  path,
  theme,
  onToggleTheme,
  onOpenPalette,
  children,
}: {
  path: string;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onOpenPalette: () => void;
  children: ReactNode;
}) {
  const { info, project, stage, selectProject } = useSession();
  const production = stage?.production ?? false;
  const { busy, snapshot } = useTasks();
  const chat = useChat();
  const gone = useServerGone();
  const route = routeOf(path);
  const current = route?.parent ?? route?.path;
  // narrow windows only: the sidebar slides in over the page
  const [menu, setMenu] = useState(false);
  useEffect(() => setMenu(false), [path]);
  useEffect(() => {
    if (!menu) {
      return;
    }
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && setMenu(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu]);

  return (
    <div className={`shell${production ? ' production' : ''}${menu ? ' menu-open' : ''}`}>
      <aside id="sidebar" className="sidebar" aria-label="Navigation">
        <a
          className="brand"
          href="/"
          onClick={(event) => {
            event.preventDefault();
            navigate('/');
          }}
        >
          <Logo size={32} />
          <span className="brand-text">
            <strong>COVA</strong> <span className="brand-sub">Studio</span>
          </span>
        </a>
        <nav>
          {sections.map((section) => (
            <NavSection key={section.title} section={section} current={current} />
          ))}
        </nav>
        <div className="sidebar-footer">
          Comdirect Validation Engine
          <br />v{info.version}
        </div>
      </aside>
      {menu ? <div className="menu-backdrop" aria-hidden="true" onClick={() => setMenu(false)} /> : null}

      <header className="header">
        <button
          type="button"
          className="ghost menu-button"
          aria-expanded={menu}
          aria-controls="sidebar"
          onClick={() => setMenu(!menu)}
        >
          Menu
        </button>
        <label className="picker">
          <span>Project</span>
          <select
            aria-label="Project"
            value={project ?? ''}
            onChange={(event) => selectProject(event.target.value)}
          >
            {info.projects.map((p) => (
              <option key={p.name} value={p.name}>
                {p.title ?? p.name}
              </option>
            ))}
          </select>
        </label>
        <StagePicker />
        {info.practice ? (
          <>
            <span
              className="badge warn practice-badge"
              title="Invented tickets, simulated Jira, Confluence, Octane and Jenkins, recorded agents. Nothing you do here changes a real system or the repository."
            >
              Practice data
            </span>
            <EndPractice />
          </>
        ) : null}
        {production ? (
          <div
            className="production-band"
            role="alert"
            title="Only tests allowed on this stage run, and every start asks you to type the stage name."
          >
            Production stage – only allowed tests run
          </div>
        ) : (
          <div className="spacer" />
        )}
        {chat?.status === 'waiting' ? (
          <a
            className="task-pill waiting"
            href="/ai"
            onClick={(event) => {
              event.preventDefault();
              navigate('/ai');
            }}
            title="The agent waits for your answer"
          >
            Agent waits
          </a>
        ) : null}
        {busy && snapshot?.task ? (
          <a
            className="task-pill"
            href="/run"
            onClick={(event) => {
              event.preventDefault();
              navigate('/run');
            }}
          >
            <span className="spinner" aria-hidden="true" /> {snapshot.task.title}
          </a>
        ) : null}
        <SyncBadge />
        <button type="button" className="ghost" onClick={onOpenPalette} title="Go to a screen">
          Search <kbd>Ctrl K</kbd>
        </button>
        <button
          type="button"
          className="ghost icon"
          onClick={onToggleTheme}
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
        >
          {theme === 'dark' ? '☀' : '☾'}
        </button>
      </header>

      <main className="content">
        {gone ? <ServerGone practice={info.practice === true} /> : null}
        <SyncBanner />
        {children}
      </main>
      <FilePanel />
    </div>
  );
}

/** The server of this page no longer answers: say so, instead of buttons that fail one by one. */
function ServerGone({ practice }: { practice: boolean }) {
  if (practice) {
    return (
      <div className="sync-banner" role="alert">
        <strong>The practice mode has ended.</strong> You can close this window. Start it again under Getting
        started in COVA Studio.
      </div>
    );
  }
  return (
    <div className="sync-banner" role="alert">
      <strong>COVA Studio was stopped.</strong> This page shows the last state. Start Studio again – with the
      shortcut on your desktop or <code>npx cova</code> – and continue in the window it opens.
    </div>
  );
}

const FOLDED = 'cova-studio:nav-open';

/** One group of the sidebar; a collapsible one stays folded until opened or while it holds the current screen. */
function NavSection({ section, current }: { section: Section; current: string | undefined }) {
  const [opened, setOpened] = useState(() =>
    window.localStorage.getItem(FOLDED)?.split(',').includes(section.title),
  );
  const holdsCurrent = section.routes.some((route) => route.path === current);
  const open = !section.collapsible || opened === true || holdsCurrent;
  const toggle = () => {
    const titles = (window.localStorage.getItem(FOLDED) ?? '')
      .split(',')
      .filter((title) => title && title !== section.title);
    window.localStorage.setItem(FOLDED, (opened ? titles : [...titles, section.title]).join(','));
    setOpened(!opened);
  };
  const id = `nav-${section.title.toLowerCase().replace(/[^a-z]+/g, '-')}`;

  return (
    <div className={`nav-section${section.collapsible ? ' collapsible' : ''}`}>
      {section.collapsible ? (
        <button
          type="button"
          className="nav-heading nav-toggle"
          aria-expanded={open}
          aria-controls={id}
          disabled={holdsCurrent}
          onClick={toggle}
        >
          <span>{section.title}</span>
          <span aria-hidden="true">{open ? '▾' : '▸'}</span>
        </button>
      ) : (
        <div className="nav-heading">{section.title}</div>
      )}
      {open ? (
        <div id={id}>
          {section.routes.map((route) => (
            <a
              key={route.path}
              href={route.path}
              className={`nav-item${current === route.path ? ' active' : ''}`}
              aria-current={current === route.path ? 'page' : undefined}
              title={route.summary}
              onClick={(event) => {
                event.preventDefault();
                navigate(route.path);
              }}
            >
              <span>{route.title}</span>
              <kbd>g {route.key}</kbd>
            </a>
          ))}
        </div>
      ) : null}
    </div>
  );
}
