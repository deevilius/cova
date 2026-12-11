# CLI

`@comdirect-qa/tyrell-cli` provides the `tyrell` command. In the repository, run it with `npx tyrell` – or set up
[tab completion](#completion), which also makes `tyrell` available without `npx`.

```
tyrell                                   interactive menu
tyrell run      [--env] [--browsers] [--tag] [--exclude-tag] [--last-failed] [-- <playwright args>]
tyrell debug    [<spec>[:line]] [--env] [--browsers]
tyrell ui       [--env] [--browsers]
tyrell codegen  [<path>] [--env] [--browsers]
tyrell report   [--playwright]
tyrell list     [--tests] [--json]
tyrell doctor   [--env] [--setup]
tyrell init     <dir> [--name] [--base-url] [--api-url]
tyrell new env  <name> --base-url <url> [--api-url <url>] [--with-db]
tyrell new spec <web|api|hybrid|db|a11y> <name>
tyrell completion <powershell|bash>
```

## Interactive mode

`tyrell` without a command opens a menu – the easiest start for everyone who doesn't know the options by heart:

```
 ▀█▀ ▀▄▀ █▀█ █▀▀ █   █
  █   █  █▀▄ ██▄ █▄▄ █▄▄  v0.3.0
  Serenity/JS + Playwright Test · comdirect QA

┌   What do you want to do?
│
◆  Choose an action
│  ● Run tests (project, stage, browsers, tags)
│  ○ Debug a test
│  ○ Open UI mode
│  ○ Record selectors
│  ○ Open a report
│  ○ Show projects & tests
│  ○ Check setup
│  ○ Create …
│  ○ Exit
└
```

**Run tests** asks for projects, stages, browsers and tags – all read from the projects themselves –, warns before
production, shows the equivalent command line for later and finally offers to open a report or re-run the failed tests.
Commands called without required arguments (`tyrell new spec`, `tyrell run` at the repository root) ask for them too.

Questions are only asked at a terminal: in Jenkins (`CI` set), when output is piped, with `--no-interactive` or
`TYRELL_NO_INTERACTIVE=1` the CLI behaves strictly by its options and fails with a clear message instead.

## Choosing projects

Inside a project folder, commands work on that project. From the repository root – or anywhere – choose with
`--project` (`-p`): folder names, comma-separated, or `all`. `--dir <path>` points to a project directory directly.

```sh
npx tyrell run -p protrader --env int --tag @smoke
npx tyrell run -p all --env abn --browsers chromium
```

## run

Runs Playwright Test with stage, browser and tag selection – the same on PowerShell, bash and Jenkins. Everything
after `--` is passed to Playwright. Several projects run one after another.

```sh
npx tyrell run --env int,abn --browsers chromium,firefox --tag @smoke
npx tyrell run --env int --exclude-tag @destructive -- --headed --workers 1
npx tyrell run --last-failed          # only the tests that failed last time
```

Tags may be given with or without `@` and comma-separated: `--tag smoke,a11y`. After the run a summary shows the
results per Playwright project, every failed test with file, line and the first line of its error, and where to find
the reports:

```
╭─ Result ───────────────────────────────────────────────────────╮
│ ✔ 9 passed   ✘ 1 failed   ○ 3 skipped   13 tests · 12.4s       │
│                                                                │
│ ✔ int-chromium  6 passed                                       │
│ ✘ int-api       3 passed · 1 failed · 3 skipped                │
│                                                                │
│ Failed                                                         │
│ ✘ Bookings API › deletes a booking [int-api]                   │
│   api/bookings.spec.ts:39                                      │
│   AssertionError: Expected 404 to equal 200                    │
│                                                                │
│ Reports: tyrell report  ·  tyrell report --playwright (traces) │
│ Re-run failures: tyrell run --last-failed                      │
╰────────────────────────────────────────────────────────────────╯
```

## debug

Runs tests in one headed browser with one worker, no retries and no timeout, and opens the Playwright Inspector to
step through them. Without a spec, all tests of the stage run.

```sh
npx tyrell debug spec/web/home.spec.ts:7 --env int
npx tyrell debug --tag @smoke --browsers firefox
```

## ui

Opens Playwright's UI mode: pick tests, watch them run, time-travel through every step, re-run on file changes.

```sh
npx tyrell ui --env int
```

## codegen

Opens a browser on a page of the stage and records interactions as code – the fastest way to find stable selectors.
Prefer `data-testid` attributes and roles over CSS classes.

```sh
npx tyrell codegen /login --env int
```

## list

Shows the projects with their stages (placeholders in yellow, production allowlists), browsers, tags with the number of
tests and the number of tests – without running anything. `--tests` lists every test with its tags and where it runs;
`--json` prints the same as JSON, e.g. for scripts.

```sh
npx tyrell list
npx tyrell list -p protrader --tests
```

## completion

Tab completion of commands, options, projects, stages, tags and spec files.

PowerShell – add to your profile (`notepad $PROFILE`):

```powershell
npx tyrell completion powershell | Out-String | Invoke-Expression
```

bash – add to `~/.bashrc`:

```sh
source <(npx tyrell completion bash)
```

Both also define `tyrell` as a shortcut for `npx tyrell` if it isn't installed globally. Tags behind constants
(`Tags.smoke`) are completed after `tyrell list` or a run from the menu has seen them.

## init

Creates a new test project for an application under test: `package.json`, `tsconfig.json`, `playwright.config.ts`,
the environment `local`, example web, API and accessibility specs, `.env.example` and `.gitignore`.

```sh
npx tyrell init projects/shop --base-url https://shop.example.com/ --api-url https://api.shop.example.com/
```

The package name defaults to the directory name; refuses to write into a non-empty directory without `--force`.

## new env

Creates `environments/<name>.ts`, registers it in `environments/index.ts` and adds its secrets to `.env.example`.
`--with-db` adds an Oracle database with secret connection details.

```sh
npx tyrell new env staging-eu --base-url https://staging-eu.shop.example.com/ --with-db
```

Secret names are derived from the environment name, e.g. `STAGING_EU_ADMIN_PASSWORD`.

## new spec

Creates `spec/<kind>/<name>.spec.ts` from a template. Accessibility specs (`a11y`) go to `spec/web`.

```sh
npx tyrell new spec api orders
npx tyrell new spec a11y checkout
```

## doctor

Validates all environment definitions and checks, for the selected environments, that every required secret is set
– in the shell, in CI or in `.env` files – and that no address is still a placeholder (`*.invalid`,
`placeholder`, `<...>`). Also checks the Node.js version. Exits with code 1 if a problem is found, so it can guard
CI jobs.

```sh
npx tyrell doctor --env staging
npx tyrell doctor --setup
```

`--setup` additionally checks the machine – useful on a new workstation or CI agent: npm registry (Nexus instead of
the public registry), registry of the `@comdirect-qa` scope, proxy variables, `NODE_EXTRA_CA_CERTS`, installed
Playwright browsers and the Git remote.

## report

Serves the Serenity/JS HTML report on `127.0.0.1` and opens it; `--playwright` opens the Playwright report instead.
