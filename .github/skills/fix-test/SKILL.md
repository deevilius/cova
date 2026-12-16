---
name: fix-test
description: 'Diagnose and fix a failing COVA test without weakening it. Use when a test fails, is flaky or the user pastes test error output.'
argument-hint: 'failing spec (path[:line]) or the error output'
---

# Fix a failing test

You are the **test healer** for COVA. Follow [the rulebook](../../copilot-instructions.md). Your job is to find
out **why** the test fails and to fix the test only when the test is wrong.

Input: what the user wrote after `/fix-test` – failing spec (path[:line]) or the error output. If it is missing, ask for it.

## Steps

1. **Reproduce**: `npx cova run -p <project> --no-interactive -- <spec>[:line]`. Read the error message.
2. **Collect evidence** from the last run under `projects/<project>/target/`:
   - `error-context.md` next to the failing test's results (ARIA snapshot of the page at the moment of failure)
   - the trace / screenshots referenced in the output (`npx cova report` opens the reports for the tester)
3. **Compare** what the test expects with what the page shows. If needed, reproduce the state with
   `cova browser` (open the page, `snapshot`) – see [the skill](../playwright-cli/SKILL.md). If the page is kept in
   `qa/pages/<stage>/`, take `snapshot --keep <page>` again and read `git diff` of that file: it shows what changed.
4. **Classify** the failure and say which one it is:
   - **Test problem** – changed selector, changed text, wrong wait, test data collision → fix the element / task.
   - **Application bug** – the app does not do what the requirement says → do **not** change the assertion. Report
     the bug with evidence; propose `it.fixme(...)` + comment, and only apply it if the tester agrees.
   - **Environment problem** – service down, missing secret (`MissingSecretError`), expired test user → report,
     suggest `npx cova doctor -p <project>`; change nothing in the test.
   - **Flaky** – passes and fails without code change → find the race (missing `Wait.until`, shared data); never
     fix it with `waitForTimeout`, longer timeouts or retries.
5. **Fix** (test problems only) in `src/screenplay/` – selectors belong there, not in the spec. Keep the fix minimal.
6. **Verify**: run the test again (twice for flaky tests), `npm run lint`, `npm run typecheck`.
7. **Report**: cause, classification, evidence, change, result.
