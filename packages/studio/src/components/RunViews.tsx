import { navigate } from '../routes';

const views = [
  { path: '/run', label: 'By tag' },
  { path: '/tests', label: 'Test tree' },
] as const;

/** The two ways to pick tests on the run screen: a form by browser and tag, or the tree of files and tests. */
export function RunViews({ current }: { current: '/run' | '/tests' }) {
  return (
    <div className="tabs run-views" role="tablist" aria-label="Pick tests">
      {views.map((view) => (
        <button
          key={view.path}
          type="button"
          role="tab"
          aria-selected={current === view.path}
          className={current === view.path ? 'active' : undefined}
          onClick={() => navigate(view.path)}
        >
          {view.label}
        </button>
      ))}
    </div>
  );
}
