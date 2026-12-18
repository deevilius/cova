# COVA Studio (web app)

COVA Studio is the web app of COVA: run tests and follow them, read results, and – step by step – plan and release
with a test library, traceability and AI. It runs **on your machine**: `cova` starts a small server on `127.0.0.1`
and opens the app in your browser. Nothing is hosted and nothing is installed besides the npm packages you already
have. Why: [decision 0003](../decisions/0003-local-web-app.md).

```sh
npx cova                 # opens COVA Studio (same as: npx cova app)
npx cova app --no-open   # only prints the sign-in link
npx cova tui             # the terminal app, until Studio covers everything
```

Stop it with <kbd>Ctrl</kbd>+<kbd>C</kbd> in the terminal.

## What it shows today

| Screen        | What it does                                                                        |
| ------------- | ----------------------------------------------------------------------------------- |
| Home          | the last run of the project and stage, the stage's addresses and roles, flaky tests |
| Results       | the last run per project × stage, failed and flaky tests with their errors          |
| other screens | announced with the phase that brings them (run, AI, test library, releases, …)      |

The header holds the **project and stage** of the session – shared with the terminal app, remembered across reloads.
A production stage turns the header red. <kbd>Ctrl</kbd>+<kbd>K</kbd> finds every screen; <kbd>g</kbd> followed by
a screen's letter goes there (<kbd>g</kbd> <kbd>o</kbd> results, <kbd>g</kbd> <kbd>h</kbd> home). The theme follows
your system and can be switched in the header.

## Roadmap

1. **Automation cockpit** – start runs and follow them live, test explorer, setup check, create projects/stages/specs.
2. **AI in the browser** – the COVA agents as a chat, with the same guard rails, approvals and audit log
   ([decision 0005](../decisions/0005-copilot-sdk.md)); test cases generated from Confluence pages and Jira tickets.
3. **Quality** – a test library of reusable regression cases by capability, published to Octane (the official
   record for acceptance), traceability Confluence → Jira → test case → spec → result, and a go/no-go view per Jira
   fix version with Jenkins and Octane results.
4. **Manual testing** – status and links of manual runs (they are executed in Octane).

## Security

The server is only reachable from your own machine and only from the browser that opened its link:

- it listens on `127.0.0.1`, never on the network;
- the link `cova` opens contains a random one-time token; the server swaps it for a cookie the page cannot read and
  that is never sent from other sites – without it, the API answers _401_;
- requests naming another host or coming from another site are refused (DNS rebinding, cross-site requests);
- the API never returns credentials: stages show addresses and role names only, like `cova list --stages`.

Do not share the link `cova app --no-open` prints – it signs in whoever opens it on your machine while the server
runs.

## For framework developers

The app lives in `packages/studio` (React + Vite), the server in `packages/cli/src/server`. `cova` rebuilds the app
when its sources changed, like the CLI itself. While working on the app:

```sh
npm run dev -w @comdirect-qa/cova-studio   # rebuilds dist/ on every change
npx cova app                               # in a second terminal; reload the page after a change
npm test -w @comdirect-qa/cova-studio      # component tests
```

For a release, `npm run studio:bundle` copies the built app into the CLI package (`packages/cli/studio`), so
`cova app` also works where the CLI is installed from Nexus.
