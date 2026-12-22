# AI assistant (GitHub Copilot)

COVA ships a rulebook and guided workflows for **GitHub Copilot** in VS Code and IntelliJ. Copilot then writes
tests the COVA way – Screenplay tasks and page elements instead of raw Playwright code – and checks its own work
with lint, typecheck and a test run.

::: warning What the assistant may not do

- **No Playwright MCP** or any other MCP browser. The assistant explores the application only with
  [`cova browser`](#exploring-the-application-with-cova-browser) in the terminal.
- It never types passwords from `.env` files and never asks you for them. For pages behind a login you log in
  yourself in the browser it opened.
- It never makes a red test green by weakening an assertion, adding sleeps, timeouts or retries.

The threat model and the controls behind these rules are described in the
[security concept for the AI harness](../security/ai-harness).
:::

## What is in the repository

| File                                     | Purpose                                                                          |
| ---------------------------------------- | -------------------------------------------------------------------------------- |
| `.github/copilot-instructions.md`        | the rulebook (MUST / SHOULD / WON'T), always loaded                              |
| `.github/instructions/*.instructions.md` | rules for specs, Screenplay, environments, API, DB, framework (by path)          |
| `.github/skills/<name>/SKILL.md`         | agent skills: the workflows (`/plan-tests`, `/write-test`, …) and `cova browser` |
| `.github/agents/cova-*.agent.md`         | custom agents (planner, generator, healer, reviewer, …) with restricted tools    |
| `AGENTS.md`                              | pointer for other AI tools                                                       |
| ESLint rules (`npm run lint`)            | enforces the hard rules – also for code the AI wrote                             |

The workflows are **agent skills**, not prompt files: VS Code's Copilot harness no longer loads `*.prompt.md`
(the Local harness that did is removed in February 2027). Skills are an open standard and also work in Copilot CLI.
Copilot picks a skill up on its own when your request fits it, or you start it explicitly with `/<name>`.

The custom agents restrict what Copilot may do (the reviewer cannot edit files; no agent has web or MCP tools) and
preload the matching skills. Hand-off buttons between agents only exist in the deprecated Local harness, so each agent
names the next step at the end instead.

## Set-up

1. Open the **repository root** (`cova/`) as the workspace, not a single project – otherwise Copilot does not find
   `.github/`.
2. `npm install` and `npx playwright install chromium` (see [Getting started](./getting-started)).
3. **VS Code**: Copilot Chat with the **Copilot** session target (not the deprecated Local harness). Pick a custom
   agent from the agent drop-down (`cova-planner`, `cova-generator`, …) or type `/write-test` etc. – type `/` to
   see all skills. `.vscode/settings.json` pre-approves `cova browser` (it checks every command itself, see
   [below](#exploring-the-application-with-cova-browser)) and `cova list --stages` / `cova list`; a confirmed
   interaction (`cova browser … --confirmed`), direct `playwright-cli` and `cova run` still ask. If your VS Code ignores auto-approve rules from workspace settings, copy that block into your
   **user** settings.
4. **IntelliJ / WebStorm**: GitHub Copilot plugin, chat in **Agent** mode. Instructions are picked up automatically. If your
   plugin version lists the skills under `/`, use them as in VS Code; otherwise start a workflow by asking
   _“Follow .github/skills/write-test/SKILL.md for …”_ – the skill files are plain Markdown and self-contained.
5. Check: ask Copilot _“Which rules apply to specs in this repository?”_ – the answer should reference
   `.github/copilot-instructions.md`.

## The workflow

```
user story ──/plan-tests──► test plan (qa/features/*/plan.md) ──/write-test──► specs + Screenplay code
                                                                     │
                     /review-tests ◄──── green ◄── lint, typecheck, run ──► red ──/fix-test──┘
```

The agents fall into two groups – COVA Studio and `cova ai` list them that way:

- **Test analysis & manual testing** – requirements, test cases (manual or automated) and Gherkin for Octane,
  exploration: Check, _Generate test cases_ and Explore (Studio, see [COVA Studio](studio.md#ai-assistant) and the
  [test library](./test-library.md)).
- **Test automation** – Playwright + Serenity/JS: Plan, Write, Fix, Review.

| Group      | Step    | Skill / agent                           | You give                                   | You get                                                  |
| ---------- | ------- | --------------------------------------- | ------------------------------------------ | -------------------------------------------------------- |
| Analysis   | Check   | `/review-requirements` · `cova-analyst` | a Confluence page (URL or id)              | one review comment with questions, posted after your OK  |
| Analysis   | Cases   | _Generate test cases_ (Studio)          | Jira ticket or Confluence page             | draft cases in `qa/library/`, optionally with Gherkin    |
| Analysis   | Explore | `/explore-app` · `cova-explorer`        | project + area, page or charter            | `projects/<p>/qa/sessions/<date>-<area>/report.md`       |
| Automation | Plan    | `/plan-tests` · `cova-planner`          | project + user story / acceptance criteria | `projects/<p>/qa/features/<feature>/plan.md` to review   |
| Automation | Write   | `/write-test` · `cova-generator`        | the plan file or a short description       | page elements, tasks, specs – lint, typecheck, run green |
| Automation | Fix     | `/fix-test` · `cova-healer`             | failing spec or error output               | cause (test / app bug / environment / flaky) and a fix   |
| Automation | Review  | `/review-tests` · `cova-reviewer`       | nothing (diff against `main`) or files     | report: must fix / should fix / nice to have             |
| Both       | Helpers | `/new-environment`, `/explain-test`     | environment data / a file                  | a new environment / an explanation in plain words        |

**Changing the framework itself** (`packages/*`) is not part of this workflow: every agent and the default Copilot
mode refuse it and point you to **`cova-framework`**. Pick that agent from the drop-down only for deliberate framework
work – it checks whether a project-level change is enough, then proposes the API change, adds unit tests, runs
`npm run verify` and updates the guide. You can still change the framework by hand; the rules only steer the AI.

The assistant always **proposes first** (files, tests, selectors, `Confidence: 1–10`, open questions) and asks
when its confidence is below 5. Read the proposal – this is where you catch misunderstandings cheaply.

**Worked example:** `projects/saucedemo` – the plan in `qa/features/shop-basics/plan.md`, the Screenplay code in
`src/screenplay/` and the specs in `spec/web/` were produced with this workflow. Where plans, reports, evidence and
page snapshots go: [Test artefacts](./test-artifacts.md).

## From the terminal: `cova ai`

The same agents also work without an IDE, through the **GitHub Copilot SDK**. `cova` opens a session in the repository
root, picks the agent and sends the first prompt – with the project and the paths filled in. The chat runs **inside
cova**:

| Command                                 | Agent            | Starts with                                                               |
| --------------------------------------- | ---------------- | ------------------------------------------------------------------------- |
| `cova ai plan [<user story>]`           | `cova-planner`   | the user story, or asks you for it                                        |
| `cova ai write [<plan \| description>]` | `cova-generator` | the plan file (`qa/features/*/plan.md`) or your description               |
| `cova ai heal [<spec>[:line]]`          | `cova-healer`    | the failing spec, or the failures of the last run                         |
| `cova ai review [<base branch>]`        | `cova-reviewer`  | the changes against `main` (or the branch you give)                       |
| `cova ai check <confluence page>`       | `cova-analyst`   | one run without chat – see [Checking requirements](./requirements-review) |
| `cova ai explore [<area \| charter>]`   | `cova-explorer`  | the area to explore, or asks you for it                                   |

```sh
npx cova ai heal spec/web/cart.spec.ts:12 -p saucedemo
```

What you see in the chat:

- the agent's answers, and each step it takes (`npx cova browser snapshot`, `edit …`) with a spinner and ✔ / ✘;
- **permission requests** as a cova choice – _Allow once_ or _Deny_ (Esc = Deny). cova never offers "always allow".
  `cova browser` and `cova list` run without asking – cova uses the same list as VS Code,
  `chat.tools.terminal.autoApprove` in `.vscode/settings.json`. `cova browser … --confirmed`, direct
  `playwright-cli`, `cova run` and file changes still ask. A command line with `>`, `$(…)` or any non-listed part always asks;
- the **terminal bell** rings when the agent waits for you (a permission, a question or your answer);
- **questions** of the agent (e.g. _"Which area should I explore?"_) as cova prompts;
- after each answer of the agent: _Your answer to the agent_ – type to continue, leave it empty to finish.
  **Ctrl+C** stops the agent's current step; a second Ctrl+C ends the session.

At the end cova lists the files the agent changed and how to continue the same session in Copilot
(`copilot --resume=<id>`). Started from `cova ai` without an agent, cova then offers the next step: a findings report → plan tests, a test plan
→ write the tests, new or changed specs → run them.

::: tip Saved permissions skip the question
If you once chose _"Always allow"_ in Copilot CLI itself, Copilot stored it for the folder in
`~/.copilot/permissions-config.json` (e.g. all `npx cova` commands, or all file changes) and will not ask again – not
in cova either. Remove entries there to be asked again.
:::

**Copilot's own chat:** `--handover` hands the terminal over to Copilot CLI as before; you come back with `/exit`.
Changing the agents' own rules is a [maintenance session](#maintenance-sessions-changing-the-agents-themselves)
(`--maintain`).
cova also does this when there is no terminal.

**Without the Copilot SDK:** add `--print` and `cova` only prints the prompt – with the agent file, the project and the
paths filled in – to paste into Copilot Chat (agent mode) in your IDE or any other AI chat opened on the repository
root:

```sh
npx cova ai heal spec/web/cart.spec.ts:12 -p saucedemo --print | clip    # Windows; macOS: | pbcopy
```

The prompt starts with _"Act as the COVA agent cova-healer: read .github/agents/cova-healer.agent.md …"_, so the
assistant follows the same agent and rulebook. One difference: only Copilot enforces the agent's tool list (e.g. the
reviewer cannot edit files) – in a plain chat that is a rule the assistant is asked to follow, not a lock.

In [COVA Studio](studio.md#ai-assistant) (`npx cova`) the agents run as a chat in the browser: pick the agent, the
specs and test plans of the project are offered to pick from, and the agent asks before each change, shows the files
it changed and offers the next step. `npx cova ai` without an agent asks the same in the terminal.

Set-up once: `npm install` in the repository root brings the Copilot SDK. For the sign-in, for `cova ai check` and
for `--handover` install GitHub Copilot CLI too (`npm install -g @github/copilot`, or let VS Code install it) and sign in by
running `copilot`. `npx cova doctor --setup` checks that both are there. The rules above apply unchanged – Copilot asks before it runs
commands or edits files (inside cova as a cova prompt), and there is no Autopilot.

## Exploring the application with cova browser

Selectors must come from the real page. The assistant runs `cova browser` in the terminal:

```sh
npx cova list --stages -p saucedemo --json            # base URL of the environment
npx cova browser open https://www.saucedemo.com
npx cova browser snapshot                   # accessibility tree with roles, names, test ids
npx cova browser close
```

`cova browser` is playwright-cli with the guard rails of the `ai` level of each environment (see
[Environments](./environments#ai-access)):

- `auto` stages (local, dev, feat-…, test): every command runs.
- `ask` stages (shared stages) and unknown sites: reading and navigating run; `click`, `fill`, `press` … stop with
  exit code 3 – the agent asks you and repeats the command with `--confirmed`, which you approve with a click.
- `blocked` (production): nothing runs (exit code 4). A click or redirect that lands there makes cova leave the
  page at once.
- Never: `eval`, `run-code`, `route`, cookies and storage, `state-load`/`-save`, `upload`, `drop`,
  `webmcp-call`. Attributes: `cova browser attr <ref> <name>`.
- Output and written snapshots/logs are redacted (passwords, TANs, tokens, IBANs, card numbers, environment secrets)
  and framed as `<untrusted-page-content>`, so the agent treats page text as data.

You can run the same commands yourself and paste the snapshot into the chat. Alternatively record a flow with
`npx cova record` and ask `/write-test` to translate the recorded code into Screenplay elements and tasks.

## Rules the tools enforce

Copilot does not always follow prose rules, so the hard ones are ESLint rules and fail `npm run lint` – in the
editor, for the assistant and in Jenkins:

- no imports from `@playwright/test` in projects
- no `waitForTimeout`, no XPath, no `it.only` / `describe.only`
- no `page` in specs (only in `src/screenplay/`)
- every `it` has at least one tag
- no hard-coded passwords or tokens outside `secret()` / `plaintext()`

## Guard rails and audit log of `cova ai`

A chat started with `cova ai …` (inside cova or handed over) has hard guard rails in front of every permission
request. They apply before auto-approve and before you are asked, and a refusal cannot be overridden from the chat:

- **Guard-rail files are off-limits** for the agent: its own rules (`.github/**`), the auto-approve list
  (`.vscode/**`), the environments with their `ai` level (`projects/*/environments/**`), the git hooks
  (`.husky/**`), the guard rails themselves (`packages/engine/src/ai/**`, `packages/engine/src/browser/**`, …), `.env`
  files and the audit log. Edits and shell commands that write them are refused; reading them is fine. Files
  outside the repository are refused too.
- **No way around the hooks or the browser guard rails**: `--no-verify`, `HUSKY=0`, `core.hooksPath`, direct
  `playwright-cli` and Copilot's `--allow-all` are refused.
- **Allow once only**: an "always allow" answer is turned into "allow once", so nothing is stored for later.

Every session writes an **audit log** to `target/ai-audit/` (git-ignored): one JSON line per prompt, agent message,
tool call, permission (with who decided: guard rail, auto-approve or you), result and the end of the session –
redacted like browser output (secrets, TANs, IBANs, card numbers). Each line carries the SHA-256 of the previous
one, so changes show:

```sh
npx cova ai audit                    # checks every log: ✔ intact, ✘ changed (exit code 1)
npx cova ai audit target/ai-audit/2026-12-16T10-00-00-000Z-cova-healer-1a2b3c.jsonl
```

Hand-overs to Copilot CLI only log start, prompt and end (Copilot's own chat is not visible to cova);
`cova ai check` logs the hash of its prompt, the comment and whether it was posted. The chain shows tampering but
does not prevent it – copy the logs to a central place if they must be kept.

### AI-assisted commits

At the end of a `cova ai` chat the files the agent changed go to `target/ai-audit/pending.json`. When you commit
one of them, a git hook adds a trailer to the message – you see it in the editor and can check it:

```text
fix(saucedemo): heal the cart test

AI-Assisted: cova-healer
```

After the commit the files are no longer pending. The hooks (`.husky/prepare-commit-msg`, `.husky/post-commit`)
work with any git host and never block a commit. Changes you make with Copilot in VS Code are not marked – say so
in the pull request. When COVA Studio [syncs your work](studio.md#sync-for-testers), its commits go through the same
hooks, so the trailer is added there too.

For the review, `cova ai commits` lists the AI-assisted commits of the branch with their files and flags changes
to guard-rail files (rules, environments, hooks …):

```sh
npx cova ai commits main            # Markdown overview for the reviewer
npx cova ai commits main --strict   # exit code 1 if an AI-assisted commit changes a guard-rail file
```

Jenkins runs it for every pull request (stage "AI-assisted changes"), archives the overview and marks the build
unstable for AI-assisted changes to guard-rail files. AI-assisted changes are reviewed and approved by a person
other than the author, like any change. `cova doctor` checks that the auto-approve list lets nothing past
`cova browser` and its confirmation, and that the hooks are active.

### Maintenance sessions: changing the agents themselves

The rules, skills and agents, the environments, the hooks and the guard rails are closed to `cova ai` in daily
work. To develop them further with an agent, start a **maintenance session** yourself:

```sh
git switch -c chore/agent-rules
npx cova ai write "add a rule for date pickers to the generator" --maintain
```

- Only from a terminal, in the chat inside cova, on a working branch – never on `main`, `master`, `develop`,
  `release*` or a detached HEAD, and not with `--print` or `--handover`. cova shows what the session may do and
  asks you to start it.
- The agent may change guard-rail files, but **every such change is asked**, with a warning naming the file – an
  auto-approve rule never lets it through.
- Still closed: `.env` files, the audit log, files outside the repository, `--no-verify`/`HUSKY=0`/`core.hooksPath`,
  direct `playwright-cli`, and `cova browser` keeps its production block.
- The audit log records the session as `maintain` with the branch and marks each guard-rail decision; commits get
  `AI-Assisted: cova-<agent> (maintenance)`, and the Jenkins stage flags the guard-rail files for the review.

`--maintain` is the only switch: no environment variable, setting or file puts a session into maintenance, so an
agent cannot do it for itself. You can still change these files by hand or with an assistant you drive in your
IDE; either way they are reviewed like any framework change.

## Tips

- Small steps: one feature, one spec at a time. Review before you continue.
- Give context: paste acceptance criteria, error output, the snapshot or codegen output.
- When the assistant says “done”, look at the test run it reports – a red test is not done.
- Found a rule that is missing or wrong? Change the rulebook in `.github/` **and** the ESLint rule and the example
  together (see `CONTRIBUTING.md`), so all three stay in sync.
