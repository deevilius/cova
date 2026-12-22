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
