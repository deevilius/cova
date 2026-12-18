import type { Route } from '../routes';

/** A screen that is announced but not built yet: what it will do and what to use until then. */
export function Planned({ route }: { route: Route }) {
  return (
    <div className="screen">
      <h1>
        {route.title} <span className="badge">{route.phase}</span>
      </h1>
      <p className="lead">{route.summary}.</p>
      <p className="muted">
        This screen comes with {route.phase} of COVA Studio. Until then, the terminal app (
        <code>cova tui</code>) and the <code>cova</code> commands do it.
      </p>
    </div>
  );
}

/** For a path that is no screen. */
export function NotFound({ path }: { path: string }) {
  return (
    <div className="screen">
      <h1>Not found</h1>
      <p className="muted">
        There is no screen <code>{path}</code>. Press <kbd>Ctrl K</kbd> to find one.
      </p>
    </div>
  );
}

/** When the browser has no session cookie – opened without the one-time link. */
export function SignedOut({ message }: { message: string }) {
  return (
    <div className="center-card">
      <img src="/favicon.svg" alt="" width={48} height={48} />
      <h1>COVA Studio</h1>
      <p>{message}</p>
      <p className="muted">
        Start it with <code>npx cova</code> in the COVA repository – it opens this page signed in. Only the
        browser on this machine that opened the link can use it.
      </p>
    </div>
  );
}
