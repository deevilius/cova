# CLI

`@comdirect-qa/cova-cli` provides the `cova` command (COVA – Comdirect Validation Engine). In the repository, run it
with `npx cova` – or set up [tab completion](#completion), which also makes `cova` available without `npx`.

```
cova                     COVA Studio, the web app on 127.0.0.1 (same as cova app)
cova app      [--demo] [--no-window] [--no-open] [--port <port>]
cova run      [-s <stages>] [-b <browsers>] [-t <tags>] [--exclude-tag <tags>] [--domain <domains>] [--last-failed] [--quarantined] [--dry-run] [-- <playwright args>]
cova browse   [<words…>] [-t <tags>]
cova debug    [<spec>[:line]] [-s <stage>] [-b <browser>]
cova report   [-s <stage>] [--playwright]  |  --collect <dir>
cova results  [--json]
cova list     [--tests] [--json]  |  --stages [-s <stages>] [--json]
cova doctor   [-s <stages>] [--setup] | --work
cova new      project <name> | stage <name> --base-url <url> | spec <web|api|hybrid|db|a11y> <name>
cova ai       plan | write | heal | review | check | explore  [<text>] [--print | --handover | --maintain]
cova ai       audit [<log file>]  |  commits [<base>] [--strict]
cova docs     [<topic>]

cova qa       check | index | rules [--json]
cova ui       [-s <stages>] [-b <browsers>]
cova record   [<path>] [-s <stage>] [-b <browser>]
cova browser  [-s=<session>] <playwright-cli command> [args] [--confirmed]
cova confluence test | page <page> | comments <page> | comment <page> --file <md>
cova completion <powershell|bash>
```

Every command explains itself: `cova <command> --help` (or `cova help <command>`) shows its usage, options and
examples. A mistyped command, project, stage or option ends with a suggestion – `Unknown stage "tset". Did you mean
"test"?` – and an option that does not belong to a command is an error instead of being ignored.

## Changed in 0.6

The terminal app is gone – [COVA Studio](#cova-studio) took its place (decision
[0003](./decisions/0003-local-web-app.md)). The commands for Jenkins and the terminal stay:

| Before                                           | Now                                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| `cova tui` (full-screen terminal app)            | `cova app` – or `cova` without a command                                                          |
| live dashboard of `cova run` at a terminal       | Playwright's own output, as in Jenkins; live view: Studio → Run                                   |
| `cova run --plain`, `cova browse --plain`        | gone – the output is always plain                                                                 |
| `cova browse`: pick tests in the terminal        | lists the tests that match `[<words…>] [-t <tags>]`; pick and run: Studio → Run tests → Test tree |
| `cova results`: full-screen view (terminal only) | prints the last runs as text, `--json` for scripts; also in CI                                    |
| arrow-key menus in the wizards                   | numbered choices: type `2`, or `1 3` / `2-4` / `a` for several, Enter for the default             |

## Changed in 0.5

The commands were regrouped; the old names are gone and say what to type instead:

| Before                                    | Now                                          |
| ----------------------------------------- | -------------------------------------------- |
| `--env` / `-e`                            | `--stage` / `-s`                             |
| `cova env`                                | `cova list --stages`                         |
| `cova codegen`                            | `cova record`                                |
| `cova init <dir>`                         | `cova new project <name>`                    |
| `cova new env`                            | `cova new stage`                             |
| `cova plan` · `write` · `heal` · `review` | `cova ai plan` · `write` · `heal` · `review` |
| `cova check` · `cova agent <name>`        | `cova ai check` · `cova ai <plan…>`          |
| `cova test`                               | `cova run`                                   |
| `specs-plan/<feature>.md`                 | `qa/features/<feature>/plan.md`              |
| `specs-plan/explore-<area>-<date>.md`     | `qa/sessions/<date>-<area>/report.md`        |

Test plans and exploration reports moved to `qa/`, see [Test artefacts](./guide/test-artifacts.md#moving-an-existing-project).

## COVA Studio

`cova` without a command (or `cova app`) starts COVA Studio: a web app served on `127.0.0.1` and opened in its own
app window of Edge or Chrome, signed in with a one-time link. Closing the window stops the server. `--no-window` opens
a tab of your normal browser instead, `--no-open` only prints the link, `--port` picks the port. `start-studio.cmd`
(Windows) and `start-studio.sh` in the repository root start it by double-click and put a shortcut on the desktop. In CI and when
output is piped `cova` prints the help instead. See [COVA Studio](./guide/studio.md).

## Questions in the terminal

Commands called without required arguments (`cova new spec`, `cova ai`, `cova run` at the repository root) ask
for them in the terminal instead. Questions are only asked at a terminal: in Jenkins (`CI` set), when output is
piped, with `--no-interactive` or `COVA_NO_INTERACTIVE=1` the CLI behaves strictly by its options and fails with a
clear message instead.

A question shows numbered choices; type the number and press Enter (Enter alone keeps the default, marked ●). Where
several can be chosen, type them separated by spaces or commas, a range like `2-4`, or `a` for all. A yes/no question
takes `y` or `n`. Ctrl+C or Ctrl+D cancels.

```
◆ Which stages?
  1 ● int
  2 ○ abn – acceptance
  numbers (e.g. 1 3, 2-4, a for all), Enter for ●
›
```

## Production stages

Stages with `production: true` are protected twice: the core only runs tests allowed there (`onlyTags`), and the CLI
asks before `run`, `debug`, `ui` and `record` start on one – at a terminal you type the stage name, without a
terminal `--allow-production` is required.

## Choosing projects

Inside a project folder, commands work on that project. From the repository root – or anywhere – choose with
`--project` (`-p`): folder names, comma-separated, or `all`. `--dir <path>` points to a project directory directly.

```sh
npx cova run -p protrader -s test21 -t @smoke
npx cova run -p protrader,comdirect-web -s feat07 -b chromium
```

## run

Runs Playwright Test with stage, browser and tag selection – the same on PowerShell, bash and Jenkins. Everything
after `--` is passed to Playwright. Several projects run one after another, and so do several stages: every stage is
its own Playwright run with its own reports and history in `target/<stage>/`, and gets its own result box.

```sh
npx cova run -s feat07,test21 -b chromium,firefox -t @smoke
npx cova run -s test21 --exclude-tag @destructive -- --headed --workers 1
npx cova run -p protrader,comdirect-web -s test21 --domain trading    # only spec/<kind>/trading/, see guide/domains.md
npx cova run --last-failed          # only the tests that failed last time
npx cova run --quarantined          # only the unstable tests in quarantine (guide/insights)
npx cova run -p protrader,comdirect-web -s test21 --dry-run  # only show what would run
```

Playwright's own line output is shown – at a terminal the same as in Jenkins. To watch a run live with a progress bar
per browser and every failure as it happens, start it in [COVA Studio](./guide/studio.md) (**Run**).

Tags may be given with or without `@` and comma-separated: `--tag smoke,a11y`. After the run a summary shows the
results per Playwright project, every failed test with file, line and the first line of its error, and where to find
the reports:

```
╭─ Result ───────────────────────────────────────────────────────╮
│ ✔ 9 passed   ✘ 1 failed   ○ 3 skipped   13 tests · 12.4s       │
│                                                                │
│ ✔ demo-chromium  6 passed                                       │
│ ✘ int-api       3 passed · 1 failed · 3 skipped                │
│                                                                │
│ Failed                                                         │
│ ✘ Bookings API › deletes a booking [int-api]                   │
│   api/bookings.spec.ts:39                                      │
│   AssertionError: Expected 404 to equal 200                    │
│                                                                │
│ Reports: cova report --stage test21  ·  … --playwright (traces) │
│ Re-run failures: cova run --stage test21 --last-failed          │
│ Step through a test: cova debug <spec>:<line> · cova ai heal │
╰────────────────────────────────────────────────────────────────╯
```

## browse

Finds tests: every test of the projects whose file or title contains all the words, with `-t` only those with the
tags – grouped by spec file, each with its line and tags, and the command line to run one. To pick tests and run or
debug them with a click, use the test explorer of [COVA Studio](./guide/studio.md).

```sh
npx cova browse cart                  # all tests with "cart" in file or title
npx cova browse -p demo -t @smoke
```

```
demo projects/demo
  spec/web/shop/cart/cart.spec.ts
    :8    Cart › lets a customer add a product to the cart @smoke
    :20   Cart › lets a customer remove a product @smoke
  run one: cova run -p demo -s <stage> -- spec/web/shop/cart/cart.spec.ts:8
```

## debug

Runs tests in one headed browser with one worker, no retries and no timeout, and opens the Playwright Inspector to
step through them. Without a spec, all tests of the stage run.

```sh
npx cova debug spec/web/home.spec.ts:7 -s test21
npx cova debug -t @smoke -b firefox
```

## ui

Opens Playwright's UI mode: pick tests, watch them run, time-travel through every step, re-run on file changes.

```sh
npx cova ui -s test21
```

## record

Opens a browser on a page of the stage and records interactions as code – the fastest way to find stable selectors.
Prefer `data-testid` attributes and roles over CSS classes.

```sh
npx cova record /login -s test21
```

## list

Shows the projects with their stages (placeholders in yellow, production allowlists), browsers, tags with the number of
tests and the number of tests – without running anything. `--tests` lists every test with its tags and where it runs;
`--json` prints the same as JSON, e.g. for scripts. `--stages` shows the details of the stages instead: base URL,
API URL, role names and tag filters – never secrets.

```sh
npx cova list
npx cova list -p protrader --tests
npx cova list -p demo --stages -s demo --json
```

## browser

`playwright-cli` for AI agents – the only way an agent may look at or act on a page. Before and after every command
`cova browser` checks the page's address against the `ai` level of the environments (`auto` / `ask` / `blocked`),
redacts secrets in the output and frames page content as untrusted. Exit code 3: the environment is `ask` – confirm
with the tester, then repeat with `--confirmed`; exit code 4: not allowed. See
[AI assistant › Exploring the application](./guide/ai-assistant#exploring-the-application-with-cova-browser).

```sh
npx cova browser open https://www.saucedemo.com
npx cova browser snapshot
npx cova browser attr e15 data-test
npx cova browser click e21 --confirmed
```

## confluence

Reads requirement pages and posts review comments – set-up and the review flow are in
[Checking requirements](./guide/requirements-review).

```sh
npx cova confluence test                       # settings and connection
npx cova confluence page 123456 --json         # a page (Markdown, or JSON)
npx cova confluence comments 123456            # its comments and replies
npx cova confluence comment 123456 --file target/requirements-review/123456.md
```

## jira

Posts a reviewed comment on a Jira ticket – the drafts of `cova ai check <ticket>`, see
[Checking requirements](./guide/requirements-review#a-jira-ticket-without-business-requirement).

```sh
npx cova jira comment SHOP-123 --file target/requirements-review/SHOP-123.md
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

## new project

Creates a new test project for an application under test: `package.json`, `tsconfig.json`, `playwright.config.ts`,
the environment `local`, example web, API and accessibility specs, `.env.example` and `.gitignore`.

```sh
npx cova new project shop --base-url https://shop.example.com/ --api-url https://api.shop.example.com/
```

The project goes to `projects/<name>` of the repository (`--dir` for another folder); the package name defaults to
the name (`--name` for another one). It refuses to write into a non-empty directory without `--force`; at a terminal
`--force` lists the files it would overwrite and asks first.

## new stage

Creates `environments/<name>.ts`, registers it in `environments/index.ts` and adds its secrets to `.env.example`.
`--with-db` adds an Oracle database with secret connection details.

```sh
npx cova new stage staging-eu --base-url https://staging-eu.shop.example.com/ --with-db
```

Secret names are derived from the environment name, e.g. `STAGING_EU_ADMIN_PASSWORD`.

## new spec

Creates `spec/<kind>/<name>.spec.ts` from a template. Accessibility specs (`a11y`) go to `spec/web`.

```sh
npx cova new spec api trading/orders/order-status
npx cova new spec a11y checkout
```

## doctor

Validates all environment definitions and checks, for the selected environments, that every required secret is set
– in the shell, in CI or in `.env` files – and that no address is still a placeholder (`*.invalid`,
`placeholder`, `<...>`). Also checks the Node.js version. Exits with code 1 if a problem is found, so it can guard
CI jobs.

```sh
npx cova doctor -s staging
npx cova doctor --setup
npx cova doctor --work
```

`--setup` additionally checks the machine – useful on a new workstation or CI agent: npm registry (Nexus instead of
the public registry), registry of the `@comdirect-qa` scope, proxy variables, `NODE_EXTRA_CA_CERTS`, installed
Playwright browsers and the Git remote.

`--work` checks what COVA assumes about the systems of the company, one by one, with the connections of COVA Studio: Does
the Jira field of the test lead exist? Is the business requirement found through the epic, and can it be read? Do tests in
Octane have the fields COVA writes, and do they demand others? Does the Jenkins job publish results? It also lists the
files that still have a `TODO(work PC)`. It only reads; nothing is created or changed.

## qa

Checks the test artefacts in `projects/<p>/qa/` and writes their index `qa/README.md` – see
[Test artefacts](./guide/test-artifacts.md). `check` exits with code 1 on an error (missing front matter, a spec that
does not exist, a link into `target/`, evidence over 500 KB, a page snapshot of an unknown stage, an index that is out
of date); snapshots older than 90 days are only a warning. For the [test library](./guide/test-library.md) it also
checks `capabilities.yml`, unique case ids, the fields of every case, that linked specs and test titles exist and that
every `testCase('<ID>')` in a spec names a case; a published case without Octane id, a case changed since its last
publish to Octane and a spec that does not name its case are warnings. It also checks the release scopes in
`qa/releases/` ([Releases and Octane](./guide/releases.md)).

```sh
npx cova qa check -p all
npx cova qa index -p demo
npx cova qa rules -p demo
```

`rules` lists the rules that apply to a project with their level and limits, and the file that set them; most of them can
be changed in `cova.rules.ts` – see [Rules](./guide/rules.md).

## octane

Sends the results of the last run of a stage to Octane: one run per library case, on the automated Octane test of the
case, for the tests that name it with `testCase('<ID>')` – see [Releases and Octane](./guide/releases.md). Runs only
with `CI` set (Jenkins); `--dry-run` shows what would be sent, also on a workstation. Needs the `OCTANE_*`
variables in the environment or the root `.env`.

```sh
npx cova octane push -p protrader -s test21 --release 2026.12
npx cova octane push -p protrader -s test21 --dry-run
```

## results

The results of the last runs – one block per project × stage with counts, duration and age, the failed (✘) and flaky
(◐) tests with location and the first line of their error, and the commands to re-run the failures and open the
reports. Shows all projects of the workspace, or the one chosen with `-p` or by the current folder. `--json` prints
the same for scripts. Traces, debugging and the trend of the last runs: COVA Studio → **Results**.

```
demo · demo ✘ 1 failed 8 passed · 1 flaky · 6.2s · 5 min ago
    ✘ Cart › lets a customer add products to the cart web/cart.spec.ts:9 · demo-chromium
      Expected 2 items, received 1
    ◐ Login › lets a customer log in web/login.spec.ts:8 · demo-chromium
    → cova run -p demo -s demo --last-failed   cova report -p demo -s demo   …
```

## report

Serves the Serenity/JS HTML report of a stage on `127.0.0.1` and opens it; `--playwright` opens the Playwright report
instead. Without `--stage` it opens the most recent stage – at a terminal it asks when there are several.

```sh
npx cova report -s test21
npx cova report -s feat07 --playwright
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
`accessibility`, `test-data`, `comdirect`, `reports`, `ci`, `ai`, `requirements`, `agents`, `cli`, `reference`, `changelog` – tab completion
knows them. Any other page name works too (`cova docs releasing`). The CLI points to the right topic where it
helps: in `--help`, in the menu, under a failed run and in `doctor`.

## ai

Works with the COVA agents in **GitHub Copilot CLI** – the same planner, generator, healer, reviewer, explorer and
analyst as in Copilot Chat, with the same rulebook. `cova` starts `copilot` in the repository root (so it finds
`.github/`), picks the agent and sends the first prompt for you; the chat runs inside cova, which asks you before every
command or file change the agent wants to make. `--handover` hands the terminal over to Copilot CLI's own chat
instead.

```sh
npx cova ai plan -p demo "As a customer I want to remove products from the cart"
npx cova ai write -p demo qa/features/cart/plan.md
npx cova ai heal spec/web/shop/cart/cart.spec.ts:12 -p demo   # without a spec: the failures of the last run
npx cova ai review                                       # changes against main
npx cova ai check 123456                                 # Confluence requirement review
npx cova ai check SHOP-123                               # Jira ticket without FA, comment on the ticket
npx cova ai explore -p demo "checkout"              # find and reproduce bugs → session report
npx cova ai heal spec/web/shop/cart/cart.spec.ts:12 --print | clip # only the prompt, e.g. for Copilot Chat
npx cova ai write "add a rule for date pickers" --maintain # maintenance session: may change guard-rail files
npx cova ai audit                                        # verify the audit logs of AI sessions
npx cova ai commits main --strict                        # AI-assisted commits of the branch (used in Jenkins)
```

Every `cova ai` session goes through the guard rails and is written to an audit log in `target/ai-audit/` – see
[AI assistant › Guard rails and audit log](./guide/ai-assistant#guard-rails-and-audit-log-of-cova-ai) and the
[security concept](./security/ai-harness).

Needs GitHub Copilot CLI (`npm install -g @github/copilot`, or let VS Code install it) – `cova doctor --setup`
checks for it. Without it, add `--print`: `cova` prints the prompt instead – paste it into Copilot Chat or any other
AI chat. The menu does this on its own when Copilot CLI is missing. More: [AI assistant › From the terminal](./guide/ai-assistant#from-the-terminal-cova-ai).
