# CLI

`@comdirect-qa/cova-cli` provides the `cova` command (COVA – comdirect validation engine). In the repository, run it
with `npx cova` – or set up [tab completion](#completion), which also makes `cova` available without `npx`.

```
cova                     interactive menu
cova run      [-s <stages>] [-b <browsers>] [-t <tags>] [--exclude-tag <tags>] [--last-failed] [--dry-run] [--plain] [-- <playwright args>]
cova browse   [-s <stages>] [-b <browsers>] [--plain]
cova debug    [<spec>[:line]] [-s <stage>] [-b <browser>]
cova report   [-s <stage>] [--playwright]  |  --collect <dir>
cova results
cova list     [--tests] [--json]  |  --stages [-s <stages>] [--json]
cova doctor   [-s <stages>] [--setup]
cova new      project <name> | stage <name> --base-url <url> | spec <web|api|hybrid|db|a11y> <name>
cova ai       plan | write | heal | review | check  [<text>] [--print]
cova docs     [<topic>]

cova ui       [-s <stages>] [-b <browsers>]
cova record   [<path>] [-s <stage>] [-b <browser>]
cova confluence test | page | comments | comment
cova completion <powershell|bash>
```

Every command explains itself: `cova <command> --help` (or `cova help <command>`) shows its usage, options and
examples. A mistyped command, project, stage or option ends with a suggestion – `Unknown stage "tset". Did you mean
"test"?` – and an option that does not belong to a command is an error instead of being ignored.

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

## Interactive mode

`cova` without a command opens a short menu – the easiest start for everyone who doesn't know the options by heart:

```
◆ What do you want to do?
  project saucedemo · stage test

  TEST
  ❯ . Repeat the last run    cova run -p saucedemo --stage test --tag @smoke
    r Run tests
    p Pick tests
    o Results & reports
    d Debug a test

  TOOLS
    u Open UI mode
    c Record selectors
    l Show projects & tests
    k Check setup
    n Create …

  HELP
    a Ask an AI agent
    h Read the docs

    w Switch project / stage
    q Exit

  Last run  ✔ saucedemo · test  ✔ 10  10 tests · 5.9s  4 min ago
  ↑↓ move · Enter or key choose · ? help · q quit
```

- **One page, one key per entry**: press the key to start right away, or move with ↑↓ and press Enter. The hint of
  the entry under the cursor explains it; `?` shows a short help. _Last run_ is the most recent result of the
  projects in view – details under _Results & reports_.

- **Run tests** asks only for projects and stages, then shows a preview – how many tests run per project, stage and
  browser – with the equivalent command line. Browsers and tags are chosen only if you want to (_Choose browsers and
  tags first_). Nothing starts before you confirm.
- **Remembered choices**: the menu keeps the project and stage you chose while it is open, and remembers the last run
  in `target/.cova/last.json` (git-ignored) – as _Repeat the last run_ and as the preselection next time.
- **Esc or Ctrl+C** in a question brings you back to the menu; in the menu itself it ends `cova` (so does `q`).
- After a run: re-run the failed tests, open a report, or ask the AI healer why a test failed.

Commands called without required arguments (`cova new spec`, `cova ai`, `cova run` at the repository root) ask
for them too. Questions are only asked at a terminal: in Jenkins (`CI` set), when output is piped, with
`--no-interactive` or `COVA_NO_INTERACTIVE=1` the CLI behaves strictly by its options and fails with a clear
message instead.

## Production stages

Stages with `production: true` are protected twice: the core only runs tests allowed there (`onlyTags`), and the CLI
asks before `run`, `debug`, `ui` and `record` start on one – at a terminal you type the stage name, without a
terminal `--allow-production` is required.

## Choosing projects

Inside a project folder, commands work on that project. From the repository root – or anywhere – choose with
`--project` (`-p`): folder names, comma-separated, or `all`. `--dir <path>` points to a project directory directly.

```sh
npx cova run -p protrader -s int -t @smoke
npx cova run -p all -s abn -b chromium
```

## run

Runs Playwright Test with stage, browser and tag selection – the same on PowerShell, bash and Jenkins. Everything
after `--` is passed to Playwright. Several projects run one after another, and so do several stages: every stage is
its own Playwright run with its own reports and history in `target/<stage>/`, and gets its own result box.

```sh
npx cova run -s int,abn -b chromium,firefox -t @smoke
npx cova run -s int --exclude-tag @destructive -- --headed --workers 1
npx cova run --last-failed          # only the tests that failed last time
npx cova run -p all -s int --dry-run  # only show what would run
```

At a terminal the run is shown in a **live dashboard**: a progress bar per Playwright project (stage × browser), the
tests running right now with their time, and every failure as soon as it happens. Keys: <kbd>↑</kbd>/<kbd>↓</kbd>
choose a failure, <kbd>Enter</kbd> shows its error, <kbd>l</kbd> shows Playwright's own output, <kbd>Ctrl+C</kbd>
stops the run (remaining stages and projects are not started). In CI, when piped, with `--no-interactive`, with
`--plain` or with `-- --ui` / `-- --debug`, Playwright's own output is shown instead. Error messages in the dashboard
are redacted like the reports.

```
✘ saucedemo · int  7/10  ✔ 6  ✘ 1  4.3s
  int-chromium ████████████████░░░░░░░░ 7/10    ✔ 6  ✘ 1

Running (3)
  › web/checkout.spec.ts:32 asks for the first name when it is missing 2.2s · int-chromium

Failed (1)
❯ ✘ web/cart.spec.ts:12 lets a customer add products to the cart · int-chromium

↑↓ failures · Enter error · l log · Ctrl+C stop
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
│ Reports: cova report --stage int  ·  … --playwright (traces) │
│ Re-run failures: cova run --stage int --last-failed          │
│ Step through a test: cova debug <spec>:<line> · cova ai heal │
╰────────────────────────────────────────────────────────────────╯
```

## browse

The test browser: all tests of a project, grouped by spec file, with their tags. Type to filter by title, file or tag
(`@smoke`; several words separated by commas must all match), choose tests with <kbd>Space</kbd> – on a file row all
its tests – or all shown tests with <kbd>Tab</kbd>, and start them with <kbd>Enter</kbd> (without a selection: the
test or file under the cursor). Then come stage and browser (or `-s` / `-b`), the production check, and the run in the
[live dashboard](#run). <kbd>Esc</kbd> clears the filter, a second <kbd>Esc</kbd> goes back. Also in the menu as
"Pick tests".

```
◆ Which tests?
  Filter @smoke▌  2 tests of 10  1 selected
  Tags   @smoke 4  @a11y 3  @destructive 1

  ❯ ◧ web/cart.spec.ts (2)
      ◼ lets a customer add a product to the cart :8 @smoke
      ◻ lets a customer remove a product :20 @smoke
  type to filter · ↑↓ move · Space select · Tab all shown · Enter run 1 test · Esc clear
```

The selection is passed to Playwright as locations – a whole file as its path, single tests as `file:line` – and the
command line to repeat the run shows them: `cova run -p saucedemo --stage int -- web/cart.spec.ts:8`.

## debug

Runs tests in one headed browser with one worker, no retries and no timeout, and opens the Playwright Inspector to
step through them. Without a spec, all tests of the stage run.

```sh
npx cova debug spec/web/home.spec.ts:7 -s int
npx cova debug -t @smoke -b firefox
```

## ui

Opens Playwright's UI mode: pick tests, watch them run, time-travel through every step, re-run on file changes.

```sh
npx cova ui -s int
```

## record

Opens a browser on a page of the stage and records interactions as code – the fastest way to find stable selectors.
Prefer `data-testid` attributes and roles over CSS classes.

```sh
npx cova record /login -s int
```

## list

Shows the projects with their stages (placeholders in yellow, production allowlists), browsers, tags with the number of
tests and the number of tests – without running anything. `--tests` lists every test with its tags and where it runs;
`--json` prints the same as JSON, e.g. for scripts. `--stages` shows the details of the stages instead: base URL,
API URL, role names and tag filters – never secrets.

```sh
npx cova list
npx cova list -p protrader --tests
npx cova list -p saucedemo --stages -s test --json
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
npx cova new spec api orders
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
```

`--setup` additionally checks the machine – useful on a new workstation or CI agent: npm registry (Nexus instead of
the public registry), registry of the `@comdirect-qa` scope, proxy variables, `NODE_EXTRA_CA_CERTS`, installed
Playwright browsers and the Git remote.

## results

The results of the last runs at a glance – one line per project × stage with counts, duration and age, below it the
failed (✘) and flaky (◐) tests. The error of the test under the cursor is shown below the list (<kbd>Enter</kbd> hides
it). From there, one key:

| Key | Does                                                                       |
| --- | -------------------------------------------------------------------------- |
| r   | re-run the failed tests of this run (`cova run --stage <s> --last-failed`) |
| t   | open the trace of the test in the Playwright trace viewer (if recorded)    |
| d   | debug the test: headed browser and Playwright Inspector                    |
| s   | open the Serenity/JS report of the stage                                   |
| p   | open the Playwright report of the stage                                    |

Shows all projects of the workspace, or the one chosen with `-p` or by the current folder. Also in the menu as "Results
& reports". Needs a terminal; in CI use `cova report --collect <dir>`.

```
◆ Results of the last runs
  ❯ ✘ saucedemo · int  ✔ 8  ✘ 1  ◐ 1  10 tests · 6.2s  5 min ago
      ✘ web/cart.spec.ts:9 lets a customer add products to the cart · int-chromium
      ◐ web/login.spec.ts:8 lets a customer log in · int-chromium · flaky
    ✔ saucedemo · local  ✔ 10  10 tests · 5.9s  3 h ago
  ↑↓ move · r re-run failed · s Serenity · p Playwright report · Esc back
```

## report

Serves the Serenity/JS HTML report of a stage on `127.0.0.1` and opens it; `--playwright` opens the Playwright report
instead. Without `--stage` it opens the most recent stage – at a terminal it asks when there are several.

```sh
npx cova report -s int
npx cova report -s abn --playwright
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

## ai

Hands over to the COVA agents in **GitHub Copilot CLI** – the same planner, generator, healer and reviewer as in
Copilot Chat, with the same rulebook. `cova` starts `copilot` in the repository root (so it finds `.github/`),
picks the agent and types the first prompt for you; you continue the conversation in the terminal.

```sh
npx cova ai plan -p saucedemo "As a customer I want to remove products from the cart"
npx cova ai write -p saucedemo specs-plan/cart.md
npx cova ai heal spec/web/cart.spec.ts:12 -p saucedemo   # without a spec: the failures of the last run
npx cova ai review                                       # changes against main
npx cova ai check 123456                                 # Confluence requirement review
npx cova ai heal spec/web/cart.spec.ts:12 --print | clip # only the prompt, e.g. for Copilot Chat
```

Needs GitHub Copilot CLI (`npm install -g @github/copilot`, or let VS Code install it) – `cova doctor --setup`
checks for it. Without it, add `--print`: `cova` prints the prompt instead – paste it into Copilot Chat or any other
AI chat. The menu does this on its own when Copilot CLI is missing. More: [AI assistant › From the terminal](./guide/ai-assistant#from-the-terminal-cova-ai).
