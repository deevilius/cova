import { type ReactNode } from 'react';

import { navigate, routeOf, sections } from '../routes';
import { useSession } from '../session';
import { useChat } from '../chat';
import { useTasks } from '../task';
import { FilePanel } from './FileView';
import { Logo } from './Logo';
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
  const { info, project, stage, stages, selectProject, selectStage } = useSession();
  const production = stage?.production ?? false;
  const { busy, snapshot } = useTasks();
  const chat = useChat();
  const current = routeOf(path)?.path;

  return (
    <div className={`shell${production ? ' production' : ''}`}>
      <aside className="sidebar" aria-label="Navigation">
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
            <div className="nav-section" key={section.title}>
              <div className="nav-heading">{section.title}</div>
              {section.routes.map((route) => (
                <a
                  key={route.path}
                  href={route.path}
                  className={`nav-item${current === route.path ? ' active' : ''}${route.phase ? ' planned' : ''}`}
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
          ))}
        </nav>
        <div className="sidebar-footer">v{info.version}</div>
      </aside>

      <header className="header">
        <label className="picker">
          <span>Project</span>
          <select
            aria-label="Project"
            value={project ?? ''}
            onChange={(event) => selectProject(event.target.value)}
          >
            {info.projects.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="picker">
          <span>Stage</span>
          <select
            aria-label="Stage"
            value={stage?.name ?? ''}
            disabled={stages.length === 0}
            onChange={(event) => selectStage(event.target.value)}
          >
            {stages.map((s) => (
              <option key={s.name} value={s.name}>
                {s.name}
                {s.production ? ' (production)' : ''}
              </option>
            ))}
          </select>
        </label>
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
        <button type="button" className="ghost" onClick={onOpenPalette} aria-label="Open command palette">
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
        <SyncBanner />
        {children}
      </main>
      <FilePanel />
    </div>
  );
}
