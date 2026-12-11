# CLI

`@comdirect-qa/cova-cli` provides the `cova` command (COVA – comdirect validation engine). In the repository, run it
with `npx cova` – or set up [tab completion](#completion), which also makes `cova` available without `npx`.

```
cova                                   interactive menu
cova run      [--env] [--browsers] [--tag] [--exclude-tag] [--last-failed] [-- <playwright args>]
cova debug    [<spec>[:line]] [--env] [--browsers]
cova ui       [--env] [--browsers]
cova codegen  [<path>] [--env] [--browsers]
cova report   [--env <stage>] [--playwright]
cova report   --collect <dir>
cova docs     [<topic>]
cova plan     [<user story>]                  cova-planner via GitHub Copilot CLI
cova write    [<plan file | description>]     cova-generator
cova heal     [<spec>[:line]]                 cova-healer
cova review   [<base branch>]                 cova-reviewer
cova agent    <planner|generator|healer|reviewer> [<text>]
cova list     [--tests] [--json]
cova doctor   [--env] [--setup]
cova init     <dir> [--name] [--base-url] [--api-url]
cova new env  <name> --base-url <url> [--api-url <url>] [--with-db]
cova new spec <web|api|hybrid|db|a11y> <name>
cova completion <powershell|bash>
```

## Interactive mode

`cova` without a command opens a menu – the easiest start for everyone who doesn't know the options by heart:

```
    ______ ____ _    __ ___
   / ____// __ \ |  / //   |   COMDIRECT VALIDATION ENGINE
  / /    / / / / | / // /| |   Serenity/JS + Playwright Test
 / /___ / /_/ /| |/ // ___ |   v0.3.0
 \____/ \____/ |___//_/  |_|

┌   COVA online. What shall we validate?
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
│  ○ Ask an agent
│  ○ Read the docs
│  ○ Exit
└
```

**Run tests** asks for projects, stages, browsers and tags – all read from the projects themselves –, warns before
production, shows the equivalent command line for later and finally offers to open a report or re-run the failed tests.
Commands called without required arguments (`cova new spec`, `cova run` at the repository root) ask for them too.

Questions are only asked at a terminal: in Jenkins (`CI` set), when output is piped, with `--no-interactive` or
`COVA_NO_INTERACTIVE=1` the CLI behaves strictly by its options and fails with a clear message instead.

## Choosing projects

Inside a project folder, commands work on that project. From the repository root – or anywhere – choose with
`--project` (`-p`): folder names, comma-separated, or `all`. `--dir <path>` points to a project directory directly.

```sh
npx cova run -p protrader --env int --tag @smoke
npx cova run -p all --env abn --browsers chromium
```

## run

Runs Playwright Test with stage, browser and tag selection – the same on PowerShell, bash and Jenkins. Everything
after `--` is passed to Playwright. Several projects run one after another, and so do several stages: every stage is
its own Playwright run with its own reports and history in `target/<stage>/`, and gets its own result box.

```sh
npx cova run --env int,abn --browsers chromium,firefox --tag @smoke
npx cova run --env int --exclude-tag @destructive -- --headed --workers 1
npx cova run --last-failed          # only the tests that failed last time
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
│ Reports: cova report --env int  ·  … --playwright (traces)   │
│ Re-run failures: cova run --env int --last-failed            │
│ Step through a test: cova debug <spec>:<line>                │
╰────────────────────────────────────────────────────────────────╯
```

## debug

Runs tests in one headed browser with one worker, no retries and no timeout, and opens the Playwright Inspector to
step through them. Without a spec, all tests of the stage run.

```sh
npx cova debug spec/web/home.spec.ts:7 --env int
npx cova debug --tag @smoke --browsers firefox
```

## ui

Opens Playwright's UI mode: pick tests, watch them run, time-travel through every step, re-run on file changes.

```sh
npx cova ui --env int
```

## codegen

Opens a browser on a page of the stage and records interactions as code – the fastest way to find stable selectors.
Prefer `data-testid` attributes and roles over CSS classes.

```sh
npx cova codegen /login --env int
```

## list

Shows the projects with their stages (placeholders in yellow, production allowlists), browsers, tags with the number of
tests and the number of tests – without running anything. `--tests` lists every test with its tags and where it runs;
`--json` prints the same as JSON, e.g. for scripts.

```sh
npx cova list
npx cova list -p protrader --tests
```

## completion

Tab completion of commands, options, projects, stages, tags and spec files.

PowerShell – add to your profile (`notepad $PROFILE`):

```powershell
npx cova completion powershell | Out-String | Invoke-Expression
```

bash – add to `~/.bashrc`:

```sh
source <(npx cova completion bash)
```

Both complete `cova` and define it as a shortcut for `npx cova` if they aren't installed globally. In PowerShell type tags without `@` (`--tag smo` + Tab → `smoke`) – `@` is reserved for splatting there, and the CLI accepts tags with or without it. Tags behind constants
(`Tags.smoke`) are completed after `cova list` or a run from the menu has seen them.

## init

Creates a new test project for an application under test: `package.json`, `tsconfig.json`, `playwright.config.ts`,
the environment `local`, example web, API and accessibility specs, `.env.example` and `.gitignore`.

```sh
npx cova init projects/shop --base-url https://shop.example.com/ --api-url https://api.shop.example.com/
```

The package name defaults to the directory name; refuses to write into a non-empty directory without `--force`.

## new env

Creates `environments/<name>.ts`, registers it in `environments/index.ts` and adds its secrets to `.env.example`.
`--with-db` adds an Oracle database with secret connection details.

```sh
npx cova new env staging-eu --base-url https://staging-eu.shop.example.com/ --with-db
```

Secret names are derived from the environment name, e.g. `STAGING_EU_ADMIN_PASSWORD`.

## new spec

Creates `spec/<kind>/<name>.spec.ts` from a template. Accessibility specs (`a11y`) go to `spec/web`.

```sh
npx cova new spec api orders
npx cova new spec a11y checkout
```

## doctor

Validates all environment definitions and checks, for the selected environments, that every required secret is set
– in the shell, in CI or in `.env` files – and that no address is still a placeholder (`*.invalid`,
`placeholder`, `<...>`). Also checks the Node.js version. Exits with code 1 if a problem is found, so it can guard
CI jobs.

```sh
npx cova doctor --env staging
npx cova doctor --setup
```

`--setup` additionally checks the machine – useful on a new workstation or CI agent: npm registry (Nexus instead of
the public registry), registry of the `@comdirect-qa` scope, proxy variables, `NODE_EXTRA_CA_CERTS`, installed
Playwright browsers and the Git remote.

## report

Serves the Serenity/JS HTML report of a stage on `127.0.0.1` and opens it; `--playwright` opens the Playwright report
instead. Without `--env` it opens the most recent stage – at a terminal it asks when there are several.

```sh
npx cova report --env int
npx cova report --env abn --playwright
npx cova report --collect target/cova-reports -p all
```

`--collect <dir>` copies the Serenity/JS reports of all selected projects and stages into `<dir>/<project>/<stage>/`
and writes `<dir>/index.html`, an overview with one tile per project × stage. Jenkins publishes it as
**COVA Reports** ([Reports](./guide/reports#all-projects-and-stages-on-one-page)).

## docs

Opens this documentation in your browser – offline, served from `127.0.0.1`. Nothing is hosted: the docs come with
the CLI package (and, in the COVA repository, from `npm run docs:build`).

```sh
npx cova docs              # start page
npx cova docs start        # quick start
npx cova docs secrets      # a topic
```

Topics: `start`, `getting-started`, `environments`, `secrets`, `writing-tests`, `web`, `api`, `hybrid`, `database`,
`accessibility`, `test-data`, `comdirect`, `reports`, `ci`, `ai`, `agents`, `cli`, `reference`, `changelog` – tab completion
knows them. Any other page name works too (`cova docs releasing`). The CLI points to the right topic where it
helps: in `--help`, in the menu, under a failed run and in `doctor`.

## agent · plan · write · heal · review

Hands over to the COVA agents in **GitHub Copilot CLI** – the same planner, generator, healer and reviewer as in
Copilot Chat, with the same rulebook. `cova` starts `copilot` in the repository root (so it finds `.github/`),
picks the agent and types the first prompt for you; you continue the conversation in the terminal.

```sh
npx cova plan -p saucedemo "As a customer I want to remove products from the cart"
npx cova write -p saucedemo specs-plan/cart.md
npx cova heal spec/web/cart.spec.ts:12 -p saucedemo   # without a spec: the failures of the last run
npx cova review                                       # changes against main
npx cova agent healer …                               # the same by agent name
npx cova heal spec/web/cart.spec.ts:12 --print | clip # only the prompt, e.g. for Copilot Chat
```

Needs GitHub Copilot CLI (`npm install -g @github/copilot`, or let VS Code install it) – `cova doctor --setup`
checks for it. Without it, add `--print`: `cova` prints the prompt instead – paste it into Copilot Chat or any other
AI chat. The menu does this on its own when Copilot CLI is missing. More: [AI assistant › From the terminal](./guide/ai-assistant#from-the-terminal-cova-agent).
