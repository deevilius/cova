# AI assistant (GitHub Copilot)

Voight ships a rulebook and guided workflows for **GitHub Copilot** in VS Code and IntelliJ. Copilot then writes
tests the Voight way – Screenplay tasks and page elements instead of raw Playwright code – and checks its own work
with lint, typecheck and a test run.

::: warning What the assistant may not do

- **No Playwright MCP** or any other MCP browser. The assistant explores the application only with
  [`playwright-cli`](#exploring-the-application-with-playwright-cli) in the terminal.
- It never types passwords from `.env` files and never asks you for them. For pages behind a login you log in
  yourself in the browser it opened.
- It never makes a red test green by weakening an assertion, adding sleeps, timeouts or retries.
  :::

## What is in the repository

| File                                     | Purpose                                                                            |
| ---------------------------------------- | ---------------------------------------------------------------------------------- |
| `.github/copilot-instructions.md`        | the rulebook (MUST / SHOULD / WON'T), always loaded                                |
| `.github/instructions/*.instructions.md` | rules for specs, Screenplay, environments, API, DB, framework (by path)            |
| `.github/skills/<name>/SKILL.md`         | agent skills: the workflows (`/plan-tests`, `/write-test`, …) and `playwright-cli` |
| `.github/agents/voight-*.agent.md`       | custom agents (planner, generator, healer, reviewer) with restricted tools         |
| `AGENTS.md`                              | pointer for other AI tools                                                         |
| ESLint rules (`npm run lint`)            | enforces the hard rules – also for code the AI wrote                               |

The workflows are **agent skills**, not prompt files: VS Code's Copilot harness no longer loads `*.prompt.md`
(the Local harness that did is removed in February 2027). Skills are an open standard and also work in Copilot CLI.
Copilot picks a skill up on its own when your request fits it, or you start it explicitly with `/<name>`.

The custom agents restrict what Copilot may do (the reviewer cannot edit files; no agent has web or MCP tools) and
preload the matching skills. Hand-off buttons between agents only exist in the deprecated Local harness, so each agent
names the next step at the end instead.

## Set-up

1. Open the **repository root** (`voight/`) as the workspace, not a single project – otherwise Copilot does not find
   `.github/`.
2. `npm install` and `npx playwright install chromium` (see [Getting started](./getting-started)).
3. **VS Code**: Copilot Chat with the **Copilot** session target (not the deprecated Local harness). Pick a custom
   agent from the agent drop-down (`voight-planner`, `voight-generator`, …) or type `/write-test` etc. – type `/` to
   see all skills. Allow `playwright-cli` in the terminal when asked. `.vscode/settings.json` pre-approves only
   reading/navigating `playwright-cli` commands and `voight env` / `voight list`; typing into pages and `voight run`
   still ask. If your VS Code ignores auto-approve rules from workspace settings, copy that block into your
   **user** settings.
4. **IntelliJ / WebStorm**: GitHub Copilot plugin, chat in **Agent** mode. Instructions are picked up automatically. If your
   plugin version lists the skills under `/`, use them as in VS Code; otherwise start a workflow by asking
   _“Follow .github/skills/write-test/SKILL.md for …”_ – the skill files are plain Markdown and self-contained.
5. Check: ask Copilot _“Which rules apply to specs in this repository?”_ – the answer should reference
   `.github/copilot-instructions.md`.

## The workflow

```
user story ──/plan-tests──► test plan (specs-plan/*.md) ──/write-test──► specs + Screenplay code
                                                                     │
                     /review-tests ◄──── green ◄── lint, typecheck, run ──► red ──/fix-test──┘
```

| Step    | Skill / agent                       | You give                                   | You get                                                  |
| ------- | ----------------------------------- | ------------------------------------------ | -------------------------------------------------------- |
| Plan    | `/plan-tests` · `voight-planner`    | project + user story / acceptance criteria | `projects/<p>/specs-plan/<feature>.md` to review         |
| Write   | `/write-test` · `voight-generator`  | the plan file or a short description       | page elements, tasks, specs – lint, typecheck, run green |
| Fix     | `/fix-test` · `voight-healer`       | failing spec or error output               | cause (test / app bug / environment / flaky) and a fix   |
| Review  | `/review-tests` · `voight-reviewer` | nothing (diff against `main`) or files     | report: must fix / should fix / nice to have             |
| Helpers | `/new-environment`, `/explain-test` | environment data / a file                  | a new environment / an explanation in plain words        |

The assistant always **proposes first** (files, tests, selectors, `Confidence: 1–10`, open questions) and asks
when its confidence is below 5. Read the proposal – this is where you catch misunderstandings cheaply.

**Worked example:** `projects/saucedemo` – the plan in `specs-plan/shop-basics.md`, the Screenplay code in
`src/screenplay/` and the specs in `spec/web/` were produced with this workflow.

## Exploring the application with playwright-cli

Selectors must come from the real page. The assistant runs `playwright-cli` in the terminal:

```sh
npx voight env -p saucedemo --json            # base URL of the environment
npx playwright-cli open https://www.saucedemo.com
npx playwright-cli snapshot                   # accessibility tree with roles, names, test ids
npx playwright-cli close
```

You can run the same commands yourself and paste the snapshot into the chat. Alternatively record a flow with
`npx voight codegen` and ask `/write-test` to translate the recorded code into Screenplay elements and tasks.

## Rules the tools enforce

Copilot does not always follow prose rules, so the hard ones are ESLint rules and fail `npm run lint` – in the
editor, for the assistant and in Jenkins:

- no imports from `@playwright/test` in projects
- no `waitForTimeout`, no XPath, no `it.only` / `describe.only`
- no `page` in specs (only in `src/screenplay/`)
- every `it` has at least one tag
- no hard-coded passwords or tokens outside `secret()` / `plaintext()`

## Tips

- Small steps: one feature, one spec at a time. Review before you continue.
- Give context: paste acceptance criteria, error output, the snapshot or codegen output.
- When the assistant says “done”, look at the test run it reports – a red test is not done.
- Found a rule that is missing or wrong? Change the rulebook in `.github/` **and** the ESLint rule and the example
  together (see `CONTRIBUTING.md`), so all three stay in sync.
