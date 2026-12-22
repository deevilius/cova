# COVA Studio (web app)

COVA Studio is the web app of COVA: it follows the quality lifecycle of a ticket – analyse the requirement, design
test cases with AI, publish them to Octane, automate a selection – and runs the tests and shows their results. It runs **on your machine**: `cova` starts a small server on `127.0.0.1`
and opens the app in its own window of Edge or Chrome – no tabs, no address bar, like a desktop app. Nothing is hosted
and nothing is installed besides the npm packages you already have. Why: [decision 0003](../decisions/0003-local-web-app.md).

**Double-click** `start-studio.cmd` in the repository folder (Windows; `start-studio.sh` on Linux and macOS). It
installs the npm packages on the first start, puts a **COVA Studio** shortcut on your desktop – from then on start
Studio from there – and opens the app window. The terminal of the shortcut starts minimized.

```sh
npx cova                   # opens COVA Studio in its own window (same as: npx cova app)
npx cova app --no-window   # opens it in a tab of your normal browser instead
npx cova app --no-open     # only prints the sign-in link
npx cova app --demo        # practice mode: invented tickets, simulated Jira, Confluence, Octane, Jenkins
```

No access to Jira or Octane yet, or something to show? The [practice mode](practice.md) has invented tickets, recorded
agents and exercises. You can also start it from Studio, under **Getting started**.

**Close the window** to stop COVA Studio, or press <kbd>Ctrl</kbd>+<kbd>C</kbd> in the terminal. The window has a
browser profile of its own (`%USERPROFILE%\.cova\studio-window`), so your normal browser, its tabs and extensions are
not touched. Without Edge or Chrome – and with `--no-window` – the app opens in a tab and stops only with
<kbd>Ctrl</kbd>+<kbd>C</kbd>.

**One Studio per repository folder.** Starting it again opens the one that already runs. Closing the terminal, logging
off or <kbd>Ctrl</kbd>+<kbd>C</kbd> also stop a run that goes on, its browsers and the reports Studio opened; a sync
gets up to five seconds to finish. A second <kbd>Ctrl</kbd>+<kbd>C</kbd> ends Studio at once. You can open as many tabs
as you like; a page whose Studio was stopped says so.

**Something went wrong?** `target/studio.log` in the repository folder notes starts, runs, syncs and errors, without
credentials – attach it when you ask for help.

## What it shows today

The sidebar follows the quality lifecycle at comdirect: requirement analysis with AI → manual test cases or Gherkin
with AI → on request, publish to Octane → automate a selection. **Octane stays the official record** for storing,
running and auditing test cases; Studio is the workbench in front of it.

| Group           | Screen             | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work            | My tickets         | your open Jira tickets – assigned to you or naming you in the test lead field (`Test-Verantwortlicher`, see Connections) – with the business requirement (FA: the Confluence pages linked to the ticket's epic), the library cases that name the ticket, how many are in Octane and automated, and the next step as a button; filter by fix version. Above: the **core** with the outcome of the last run on the chosen stage (orange: failed, yellow: flaky, green: all passed), **Run tests** and the next ticket. Below: failed and unstable tests, the stage's addresses and roles |
| Library         | Regression library | the reusable regression cases of the project by domain and capability – filter, read, edit, create; **Generate test cases** (manual or Gherkin) with AI; **Publish to Octane**; drift and last local result per case ([test library](test-library.md))                                                                                                                                                                                                                                                                                                                                 |
| Automation      | Run tests          | **By tag**: browsers, domains and tags, how many tests will run, the `cova run` command line; **Test tree**: the spec files and tests, filtered by text and tag – run a file or a test, debug a test, open it in VS Code. Then the run live: progress, failures, output                                                                                                                                                                                                                                                                                                                |
| Automation      | Results            | the last run per project × stage with its trend, failed and flaky tests with their errors; re-run failed, open the Serenity/JS or Playwright report, open a test's trace, debug it; the builds of the Jenkins job                                                                                                                                                                                                                                                                                                                                                                      |
| Automation      | Insights           | why tests fail (application, test, environment), unstable tests and the quarantine, what the library lacks, and key figures ([insights](insights.md))                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Automation      | Agents             | the COVA agents as a chat – check a requirement, explore, plan, write, heal, review                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Settings & help | Getting started    | what COVA Studio is, the first steps with their real state – keep my work synced, check setup, set up connections – and where to read more; Home points here while a step is open                                                                                                                                                                                                                                                                                                                                                                                                      |
| Settings & help | Connections        | the address patterns of the test environments; Jira, Octane, Jenkins and Confluence: addresses per user, tokens in the Windows Credential Manager                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Settings & help | Check setup        | the checks of `cova doctor` for the stage, optionally of this machine; `cova doctor --work` in the terminal checks Jira, Confluence, Octane and Jenkins                                                                                                                                                                                                                                                                                                                                                                                                                                |
| Settings & help | Create             | a spec from a template, a stage or a project – like `cova new` and `cova init`, never overwriting a file                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Settings & help | Docs               | this documentation inside Studio – guide, CLI reference, decisions, security, contributing; the API reference stays in `cova docs reference`                                                                                                                                                                                                                                                                                                                                                                                                                                           |

A click on a ticket in **My tickets** opens its **workspace** (`/tickets/<key>`), the lifecycle step by step:

1. **Analyze** – the FA pages of the ticket's epic, each with _Check with the analyst_ (`cova ai check` in the chat;
   the comment is posted in Confluence only after your OK). A ticket without FA is checked itself (_Check the ticket with
   the analyst_), the comment goes to Jira after your OK.
2. **Design** – choose _Manual steps_ or _Manual steps + Gherkin_ per ticket, then _Generate test cases with AI_: the
   planner drafts library cases from the ticket, its FA and its description, each naming the ticket in `jira`. The
   table lists the ticket's cases; _Mark reviewed_ sets a draft to `reviewed`.
3. **Publish** – tick the reviewed cases (or published ones that changed) and publish them to Octane; links to the
   cases in Octane.
4. **Automate** – every case of the ticket gets points by `requirements/automation-criteria.md` (regression,
   priority, Screenplay blocks of the capability, runs in every acceptance, requirement without open questions);
   exclusions such as a TAN, a letter or a layout judgement keep a case manual. From the threshold on a case is
   suggested and preselected – you decide, then _Plan the automation_ starts the planner with the chosen cases.
5. **Verify** – the automated cases with their last local result, _Run … on `<stage>`_ for the ticket's specs, and a
   link to the nightly Jenkins job on test00 under Results.

**Settings & help** is folded at the foot of the sidebar; it opens with a click and stays open while it holds the
current screen.

Release scope, go/no-go, traceability and the manual worklist are done in Octane, the official record; Studio links
there from each ticket and case.

One task runs at a time: while a run or a debug session goes on, the header shows it and
the start buttons wait. Reports open in a new browser tab, traces and the Playwright Inspector in their own window.
**Open in VS Code** uses VS Code's `vscode://` links – the browser asks once whether to allow them.

On a **production stage** every start asks you to type the stage's name – checked again by the server, so no page
and no script can skip it.

The header holds the **project and stage** of the session – shared with the wizards of the CLI, remembered across reloads.
The stage stays when you switch between the comdirect projects. Their stage list holds your own environments, `test00`
and `test19`; **Other…** opens any other one by its name ([test environments](comdirect.md#test-environments)).
A production stage turns the header red. <kbd>Ctrl</kbd>+<kbd>K</kbd> finds every screen; <kbd>g</kbd> followed by
a screen's letter goes there (<kbd>g</kbd> <kbd>o</kbd> results, <kbd>g</kbd> <kbd>h</kbd> home). The theme follows
your system and can be switched in the header.

Help in Studio links to the matching page of the **Docs** screen (<kbd>g</kbd> <kbd>d</kbd>); the full site with
search and the API reference is still `cova docs`.

Studio replaced the full-screen terminal app (`cova tui`), which is gone. The commands for Jenkins and the terminal
stay, see [CLI](../cli.md#changed-in-0-6).

## AI assistant

The chat runs the agents of `.github/agents` on the GitHub Copilot SDK with your own Copilot licence – the same
session as `cova ai` in the terminal, with the same rules ([decision 0005](../decisions/0005-copilot-sdk.md),
[security concept](../security/ai-harness.md)):

- every command and every change waits for **Allow once** or **Deny** – with the command or the diff in front of you;
  "always" is never offered; read-only commands of the auto-approve list run without asking;
- guard-rail files (rules, environments, hooks, the guard rails themselves, `.env`) are refused before you are asked;
- everything goes to the audit log `target/ai-audit/` (`cova ai audit` checks it), changed files are marked for the
  commit hooks;
- one chat at a time; it survives a reload of the page and ends with **End session** or when `cova app` stops;
- the chat runs on the GitHub Copilot SDK; when it is not installed or its runtime is blocked, the chat says so and
  does not start – `cova doctor --setup` shows what is missing.

When the session ends, the app lists the changed files, offers the next step – run the new specs, write the tests of
a new plan – and the command to continue in the terminal (`copilot --resume=…`). Review every change before it is
shared (see [Reading and editing files](#reading-and-editing-files) and [Sync](#sync-for-testers)). Maintenance
sessions (`--maintain`) stay in the terminal.

The picker shows the agents in two groups:

| Group                              | Agents                                                                  | Result                                                                                        |
| ---------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| **Test analysis & manual testing** | Check a requirement in Confluence, Generate test cases, Explore the app | review comments, library cases (manual or automated) for Octane with Gherkin, session reports |
| **Test automation**                | Plan tests, Write tests, Fix a failing test, Review test changes        | test plans, Screenplay code and specs (Playwright + Serenity/JS), fixes, a review report      |

**Generate test cases** asks the planner for draft cases in `qa/library/<domain>/<capability>/`: COVA gives it the next free
id and the capabilities of the project, the agent reads the Confluence page (or asks you to paste the ticket), writes
`status: draft` cases and runs `cova qa check`. Tick **Also write Gherkin scenarios** and every case gets a
`## Gherkin` section with one Given/When/Then scenario in business language. Review the cases in a pull request like
code; "Publish to Octane" in the [test library](./test-library.md) takes them to Octane.

## Reading and editing files

A path of the repository in the chat – `projects/demo/qa/sessions/2026-12-18-menu/report.md`, also in
backticks or as a link – opens the file in a **side panel**, next to the chat. Markdown is rendered with its front
matter, tables and screenshots; links to other files open in the panel too. ⤢ opens the file as its own page
(`/files?path=…`), **VS Code** opens it there.

**Edit** turns a test artefact – Markdown in `projects/<p>/qa/` – into a text editor; **Save** (or
<kbd>Ctrl</kbd>+<kbd>S</kbd>) writes it, refreshes `qa/README.md` like `cova qa index` and shows what
`cova qa check` finds in the file. If an agent changed the file while you edited it, Studio asks whether to load
its version or keep yours. Other files are read-only in Studio.

## Sync for testers

If you don't use Git yourself, let Studio do it. **Getting started** asks _"Do you use Git yourself?"_ – click
**Keep my work synced** (or later: the badge in the header). From then on Studio – on start, every 5 minutes,
after an agent's turn and 30 seconds after you saved a file:

1. keeps your `main` on the latest state while you have nothing of your own;
2. saves your changes in `projects/` in Git on the branch of your ticket (changes elsewhere it leaves to a developer
   and lists them);
3. brings in what your colleagues merged into `main`;
4. uploads your branch to Bitbucket.

**One branch per ticket.** In a ticket's workspace, **Work on QA-123** saves what you were doing and switches to the
branch `ticket/QA-123` – a new one from the latest `main`, or the one you (or your second laptop) started earlier.
Changes you make on `main` without picking a ticket go to your own branch `tester/<your name>`.

The badge says **Synced**, **Not synced yet**, **Offline** (your work is safe, it tries again later) or **Sync
paused**. Paused means you and a colleague changed the same file: Studio stops, changes nothing and keeps your work.
**Copy report for a developer** puts what they need on the clipboard.

When your work is ready, **Share for review** opens Bitbucket with a pull request of your branch into `main` –
click Create there. Once it is merged and Bitbucket deleted the branch, the next sync takes you back to `main` and
removes the branch on your laptop. A branch deleted without a merge pauses sync – your work stays on your laptop.

Developers answer _"Yes, I use Git myself"_ and use Git as usual. Why and how: [decision 0006](../decisions/0006-tester-sync.md),
[decision 0008](../decisions/0008-branching.md) and [Branching](../contributing/branching.md).

## Security

The server is only reachable from your own machine and only from the browser that opened its link:

- it listens on `127.0.0.1`, never on the network;
- the link `cova` opens contains a random one-time token; the server swaps it for a cookie the page cannot read and
  that is never sent from other sites – without it, the API answers _401_;
- requests naming another host or coming from another site are refused (DNS rebinding, cross-site requests);
- the API never returns credentials: stages show addresses and role names only, like `cova list --stages`;
- what starts something is a `POST` with a JSON body – a plain cross-site form can't send one; names, tags and spec
  paths are checked before anything runs, and only traces below the project's `target/` folder can be opened.

Do not share the link `cova app --no-open` prints – it signs in whoever opens it on your machine while the server
runs.

## For framework developers

The app lives in `packages/studio` (React + Vite), the server in `packages/server/src`. `cova` rebuilds the app
when its sources changed, like the CLI itself. While working on the app:

```sh
npm run dev -w @comdirect-qa/cova-studio   # rebuilds dist/ on every change
npx cova app                               # in a second terminal; reload the page after a change
npm test -w @comdirect-qa/cova-studio      # component tests
```

For a release, `npm run studio:bundle` copies the built app into the server package (`packages/server/studio`),
so `cova app` also works where the CLI is installed from Nexus.
