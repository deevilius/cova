# CLI

`@comdirect-qa/cova-cli` provides the `cova` command (COVA – comdirect validation engine). In the repository, run it
with `npx cova` – or set up [tab completion](#completion), which also makes `cova` available without `npx`.

```
cova                     COVA Studio, the web app on 127.0.0.1 (same as cova app)
cova app      [--no-open] [--port <port>]
cova tui                 terminal app (interactive mode)
cova run      [-s <stages>] [-b <browsers>] [-t <tags>] [--exclude-tag <tags>] [--last-failed] [--dry-run] [--plain] [-- <playwright args>]
cova browse   [-s <stages>] [-b <browsers>] [--plain]
cova debug    [<spec>[:line]] [-s <stage>] [-b <browser>]
cova report   [-s <stage>] [--playwright]  |  --collect <dir>
cova results
cova list     [--tests] [--json]  |  --stages [-s <stages>] [--json]
cova doctor   [-s <stages>] [--setup]
cova new      project <name> | stage <name> --base-url <url> | spec <web|api|hybrid|db|a11y> <name>
cova ai       plan | write | heal | review | check | explore  [<text>] [--print | --handover | --maintain]
cova ai       audit [<log file>]  |  commits [<base>] [--strict]
cova docs     [<topic>]

cova qa       check | index
cova ui       [-s <stages>] [-b <browsers>]
cova record   [<path>] [-s <stage>] [-b <browser>]
cova browser  [-s=<session>] <playwright-cli command> [args] [--confirmed]
cova confluence test | page <page> | comments <page> | comment <page> --file <md>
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
| `specs-plan/<feature>.md`                 | `qa/features/<feature>/plan.md`              |
| `specs-plan/explore-<area>-<date>.md`     | `qa/sessions/<date>-<area>/report.md`        |

Test plans and exploration reports moved to `qa/`, see [Test artefacts](./guide/test-artifacts.md#moving-an-existing-project).

## COVA Studio

`cova` without a command (or `cova app`) starts COVA Studio: a web app served on `127.0.0.1` and opened in your
browser, signed in with a one-time link. `--no-open` only prints the link, `--port` picks the port. In CI and when
output is piped `cova` prints the help instead. See [COVA Studio](./guide/studio.md).

## Interactive mode

`cova tui` opens a full-screen terminal app – the easiest start for everyone who doesn't know the
options by heart. It first asks **which project** you test and **on which stage** (pre-selected: the last session;
started inside a project folder it only asks for the stage, a project with one stage needs no question). The whole
session then works in this project and stage – no screen asks for them again. The menu stays on the left, the open screen fills the rest – each in a frame with its title, the
frame of what has the keys in colour – and the status bar shows where the keys go and what they do:

```
 COVA  comdirect validation engine                            P  saucedemo   S  test  v0.4.0
╭─ Menu ───────────────────╮╭─ Run tests · stage test (S changes it) · Enter starts ───────╮
│ ▶ TEST                   ││ ❯ Browsers  ◼ chromium  ◻ firefox    ╭──────────────────────╮│
│   . Repeat last run      ││   Tags      ◻ @smoke  ◻ @prod-safe   │ This run · 10 tests  ││
│ ▌ r Run tests            ││                                      │ ✔ saucedemo · test   ││
│   p Pick tests           ││ [ Start 10 tests ]  Enter            │ cova run -p sauce…   ││
│   o Results              ││                                      ╰──────────────────────╯│
│   d Debug a test         ││                                                              │
│ ✦ AI · AUTOMATION        ││                                                              │
│   l Plan tests           ││                                                              │
│   w Write tests          ││                                                              │
│   f Fix tests            ││                                                              │
│   v Review changes       ││                                                              │
│   x Explore the app      ││                                                              │
│ ✦ AI · MANUAL            ││                                                              │
│   e Check requirements   ││                                                              │
│     Manual tests soon    ││                                                              │
│     Write Gherkin soon   ││                                                              │
│ ⚒ TOOLS                  ││                                                              │
│   t Projects & tests     ││                                                              │
│   u UI mode              ││                                                              │
│   c Record selectors     ││                                                              │
│   k Check setup          ││                                                              │
│   n Create …             ││                                                              │
│ ? HELP                   ││                                                              │
│   h Docs                 ││                                                              │
│   m Messages             ││                                                              │
│ ──────────────────────── ││                                                              │
│   P Switch project       ││                                                              │
│   q Exit                 ││                                                              │
╰──────────────────────────╯╰──────────────────────────────────────────────────────────────╯
 SCREEN  ↑↓ move · Space choose · a all · Enter start · Esc menu                     ● idle
```

- **Menu**: press the letter of an entry, or move with ↑↓ and press Enter. Tab (or →) goes to the open screen, Esc
  back to the menu. `?` shows the keys, `q` or Ctrl+C in the idle menu ends `cova`.
- **Project and stage of the session**: shown in the header. `P` (_Switch project_) goes back to the start screen
  (Esc returns to where you were), `S` changes only the stage. A production stage must be typed out to be chosen,
  and the header turns into a red warning band. Runs of several projects at once stay a command: `cova run -p a,b`.
- **Command palette**: `:` in the menu or Ctrl+P anywhere finds every screen and action by name – also docs topics
  and AI agents.
- **Run tests** is a form: browsers and tags (the project and stage are the session's), with a preview of how many tests run per project,
  stage and browser and the equivalent `cova run …` command line. Enter starts the run.
- **Home**: the COVA logo in a colour gradient (in a tall enough window), tiles for the last run (with its trend), unstable tests, the set-up and the test plans.
- **Live run**: a progress bar over all tests and a tile per outcome, then the run dashboard with the running tests and failures above, the Playwright output below
  (PgUp/PgDn). Afterwards: `r` re-runs the failed tests, `s` / `p` open the Serenity/JS or Playwright report, `a` asks
  the AI healer, `o` opens the results. While a task runs the menu is locked – one task at a time; Ctrl+C stops it.
- **Results**: runs on the left – the selected one with a bar of its outcomes and the trend of its last runs (one
  coloured cell per run, a sparkline of the durations) – their failed and flaky tests on the right, the error below; open the trace, debug
  the test or re-run the failures from there.
- **Pick tests** filters and selects single tests, **Projects & tests** shows projects, stages, files and tests as a
  tree – run, debug or open any of them in the editor.
- **Check setup** ticks off the checks of `cova doctor --setup` as they come; Enter shows the fix.
- **Debug, UI mode, Record and traces** take over the terminal and come back to `cova` when they end.
- **AI**: every agent has its own menu entry, in two sections: **AI · Automation** for automated tests (plan, write,
  fix, review, explore) and **AI · Manual** for manual testing (check requirements; manual test cases and Gherkin are
  announced as _soon_ – greyed out, choosing them only says so, and in a low window they are left out). Every agent
  works in the project of the session; its form asks for what the agent needs (spec,
  plan, page or text); Enter goes to the next field and starts on the last one. The chat runs inside the app: the
  conversation in the content area – a header line with the speaker (_You_, the agent) whenever it changes –, before each change or command the agent asks (Allow once, Deny – never
  "always") and shows what an edit would change as a diff, and after each answer you reply or press Enter on an
  empty line to finish. The agent's Markdown is formatted; three or more steps in a row fold into one line (Ctrl+O
  shows them all).
  Ctrl+C stops the agent's step, twice ends the chat. At the end it lists the changed files and offers the next step
  (e.g. the generator for a new plan, or running the new specs). Without Copilot CLI the screen shows the prompt for
  Copilot Chat; a Copilot CLI without ACP mode takes over the terminal instead.
- **Reports** open in the browser while `cova` stays usable; their servers run in the background until `cova` ends
  (no Ctrl+C needed).
- **Messages** (`m`) shows what commands printed while the app was open.
- **Remembered choices**: the last run and the project and stage of the last session are kept in
  `target/.cova/last.json` (git-ignored) – as _Repeat last run_ and as the preselection next time. `target/.cova/history.json` keeps the last 200 runs for the trends.
- **Dialogs** (help, palette, pickers, confirmations) open over the screen.
- **Look**: `NO_COLOR` turns colours off, `COVA_THEME=light` uses colours that read well on a light terminal,
  `COVA_ICONS=nerd` shows Nerd Font icons in the menu. Windows narrower than 100 columns get a narrow menu.
- A production stage asks you to type its name before anything starts on it.

The app needs a terminal of at least 80 × 20 characters.

Commands called without required arguments (`cova new spec`, `cova ai`, `cova run` at the repository root) ask
for them in the terminal instead. Questions are only asked at a terminal: in Jenkins (`CI` set), when output is
piped, with `--no-interactive` or `COVA_NO_INTERACTIVE=1` the CLI behaves strictly by its options and fails with a
clear message instead.

## Production stages

Stages with `production: true` are protected twice: the core only runs tests allowed there (`onlyTags`), and the CLI
asks before `run`, `debug`, `ui` and `record` start on one – at a terminal you type the stage name, without a
terminal `--allow-production` is required.

## Choosing projects

Inside a project folder, commands work on that project. From the repository root – or anywhere – choose with
`--project` (`-p`): folder names, comma-separated, or `all`. `--dir <path>` points to a project directory directly.

```sh
npx cova run -p protrader -s test -t @smoke
npx cova run -p all -s feat -b chromium
```

## run

Runs Playwright Test with stage, browser and tag selection – the same on PowerShell, bash and Jenkins. Everything
after `--` is passed to Playwright. Several projects run one after another, and so do several stages: every stage is
its own Playwright run with its own reports and history in `target/<stage>/`, and gets its own result box.

```sh
npx cova run -s feat,test -b chromium,firefox -t @smoke
npx cova run -s test --exclude-tag @destructive -- --headed --workers 1
npx cova run --last-failed          # only the tests that failed last time
npx cova run -p all -s test --dry-run  # only show what would run
```

At a terminal the run is shown in a **live dashboard**: a progress bar per Playwright project (stage × browser), the
tests running right now with their time, and every failure as soon as it happens. Keys: <kbd>↑</kbd>/<kbd>↓</kbd>
choose a failure, <kbd>Enter</kbd> shows its error, <kbd>l</kbd> shows Playwright's own output, <kbd>Ctrl+C</kbd>
stops the run (remaining stages and projects are not started). In CI, when piped, with `--no-interactive`, with
`--plain` or with `-- --ui` / `-- --debug`, Playwright's own output is shown instead. Error messages in the dashboard
are redacted like the reports.

```
✘ saucedemo · test  7/10  ✔ 6  ✘ 1  4.3s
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
│ Reports: cova report --stage test  ·  … --playwright (traces) │
│ Re-run failures: cova run --stage test --last-failed          │
│ Step through a test: cova debug <spec>:<line> · cova ai heal │
╰────────────────────────────────────────────────────────────────╯
```

## browse

The test browser: all tests of a project, grouped by spec file, with their tags. Type to filter by title, file or tag
(`@smoke`; several words separated by commas must all match), choose tests with <kbd>Space</kbd> – on a file row all
its tests – or all shown tests with <kbd>Tab</kbd>, and start them with <kbd>Enter</kbd> (without a selection: the
test or file under the cursor). Then come stage and browser (or `-s` / `-b`), the production check, and the run in the
[live dashboard](#run). <kbd>Esc</kbd> clears the filter, a second <kbd>Esc</kbd> goes back. Also in the terminal app as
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
command line to repeat the run shows them: `cova run -p saucedemo --stage test -- web/cart.spec.ts:8`.

## debug

Runs tests in one headed browser with one worker, no retries and no timeout, and opens the Playwright Inspector to
step through them. Without a spec, all tests of the stage run.

```sh
npx cova debug spec/web/home.spec.ts:7 -s test
npx cova debug -t @smoke -b firefox
```

## ui

Opens Playwright's UI mode: pick tests, watch them run, time-travel through every step, re-run on file changes.

```sh
npx cova ui -s test
```

## record

Opens a browser on a page of the stage and records interactions as code – the fastest way to find stable selectors.
Prefer `data-testid` attributes and roles over CSS classes.

```sh
npx cova record /login -s test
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
npx cova qa index -p saucedemo
```

## octane

Sends the results of the last run of a stage to Octane: one run per library case, on the automated Octane test of the
case, for the tests that name it with `testCase('<ID>')` – see [Releases and Octane](./guide/releases.md). Runs only
with `CI` set (Jenkins); `--dry-run` shows what would be sent, also on a workstation. Needs the `OCTANE_*`
variables in the environment or the root `.env`.

```sh
npx cova octane push -p saucedemo -s abn --release 2026.12
npx cova octane push -p saucedemo -s test --dry-run
```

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

Shows all projects of the workspace, or the one chosen with `-p` or by the current folder. Also in the terminal app as
"Results". Needs a terminal; in CI use `cova report --collect <dir>`.

```
◆ Results of the last runs
  ❯ ✘ saucedemo · test  ✔ 8  ✘ 1  ◐ 1  10 tests · 6.2s  5 min ago
      ✘ web/cart.spec.ts:9 lets a customer add products to the cart · int-chromium
      ◐ web/login.spec.ts:8 lets a customer log in · int-chromium · flaky
    ✔ saucedemo · local  ✔ 10  10 tests · 5.9s  3 h ago
  ↑↓ move · r re-run failed · s Serenity · p Playwright report · Esc back
```

## report

Serves the Serenity/JS HTML report of a stage on `127.0.0.1` and opens it; `--playwright` opens the Playwright report
instead. Without `--stage` it opens the most recent stage – at a terminal it asks when there are several.

```sh
npx cova report -s test
npx cova report -s feat --playwright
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
npx cova ai plan -p saucedemo "As a customer I want to remove products from the cart"
npx cova ai write -p saucedemo qa/features/cart/plan.md
npx cova ai heal spec/web/cart.spec.ts:12 -p saucedemo   # without a spec: the failures of the last run
npx cova ai review                                       # changes against main
npx cova ai check 123456                                 # Confluence requirement review
npx cova ai explore -p saucedemo "checkout"              # find and reproduce bugs → session report
npx cova ai heal spec/web/cart.spec.ts:12 --print | clip # only the prompt, e.g. for Copilot Chat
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
