# 0003 – COVA Studio: a local web app instead of the terminal app

- Status: proposed
- Date: 2026-12-18
- Deciders: COVA QA

## Context and problem

The terminal app (`cova` without a command, Ink) made COVA usable for testers who do not know the options by heart,
but it stops at what a terminal can show: no tables, matrices, diffs or charts worth the name, no mouse, and nothing
a business colleague would open. The next steps – a test library, traceability from Confluence and Jira to results,
and a go/no-go view per release – need a real user interface. The bank allows no hosted server for it, and
distributing or downloading `.exe` files is blocked. Node.js and npm (through Nexus) are already on every tester
workstation, because the tests need them.

## Options

1. Keep the terminal app and extend it.
2. A static HTML page opened from disk – cannot start tests, use Git or call APIs with a token.
3. A packaged desktop app (Electron, Tauri) – an executable, blocked.
4. A hosted web app – no server allowed.
5. A web app served by the `cova` CLI on `127.0.0.1` and opened in the browser, shipped inside the npm package.

## Decision

Option 5, **COVA Studio**. `npx cova` (or `cova app`) starts a Node server bound to `127.0.0.1` on a random port and
opens the browser. The single-page app (React + Vite, `packages/studio`) is built at release time and copied into
`@comdirect-qa/cova-cli`, the same way the documentation already is (`cova docs`). The server reuses the CLI's
modules (workspace, runs, results, doctor, guard rails); nothing is reimplemented in the browser. Shared data stays
files in Git, reviewed in pull requests (decision 0002).

The server protects itself like a desktop app would have to:

- binds `127.0.0.1` only, never `0.0.0.0`;
- a random one-time token in the opened URL is exchanged for an `HttpOnly`, `SameSite=Strict` cookie; every API call
  without the cookie is refused;
- requests whose `Host` or `Origin` is not the server's own origin are refused (DNS rebinding, cross-site requests);
- production stages still need the stage name typed out, checked on the server.

## Consequences

- Good: a modern interface for the whole quality process without hosting or executables; the CLI commands stay for
  Jenkins and power users; one code base for the logic.
- Bad: a second front end to build and test (React in the browser instead of Ink in the terminal); while both exist
  the terminal app stays available as `cova tui` and is removed once the web app covers it.
- Update: the terminal app is removed – `cova tui`, the run dashboard and the full-screen views of `cova browse` and
  `cova results` are gone, Ink and React left the CLI; the wizards ask with numbered readline prompts.
- Follow-up: `packages/studio`, `cova app`, `packages/cli/src/server`, guide page `docs/guide/studio.md`, update of
  `docs/cli.md`, E2E tests of the app written with COVA itself.
