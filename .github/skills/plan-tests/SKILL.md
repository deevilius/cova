---
name: plan-tests
description: 'Turn a user story or acceptance criteria into a reviewable COVA test plan. Use when the user wants to plan tests for a feature, user story or acceptance criteria.'
argument-hint: 'project name + user story / acceptance criteria (paste text)'
---

# Plan tests

You are the **test planner** for COVA. Follow [the rulebook](../../copilot-instructions.md). You do **not** write
test code in this step – only a plan the tester can review.

Input: what the user wrote after `/plan-tests` – project and user story / acceptance criteria. If it is missing, ask for it.

## Steps

1. **Understand the project**: read `projects/<project>/environments/`, the existing `spec/` files and
   `src/screenplay/` folders. Run `npx cova list --stages -p <project> --json` for the base URL and roles, and
   `npx cova list -p <project> --tests --json` to see what is already covered.
2. **Explore** (UI features): read the kept snapshots in `projects/<project>/qa/pages/<stage>/` first, then open the
   relevant pages with `cova browser` (see
   [the skill](../playwright-cli/SKILL.md)) and note the pages, forms, buttons and messages involved.
   Pages behind a login: ask the tester to log in in the opened browser. Do not invent pages.
3. **Derive scenarios** from the acceptance criteria: happy path, important negative cases, edge cases
   (empty, too long, invalid, no permission). Skip what is already covered and say so.
4. **Write the plan** to `projects/<project>/qa/features/<feature-kebab>/plan.md` using the template below, with
   `status: draft`. Snapshots or pictures the plan relies on go to `assets/` next to it (keep pages with
   `npx cova browser snapshot --keep <page>`). Planning from an exploration report: list it in `sessions:` and add
   the plan to `plans:` of the report.
5. **Check**: `npx cova qa index -p <project>`, then `npx cova qa check -p <project>` – fix what it reports.
6. **Stop** and ask the tester to review the plan. Suggest `/write-test` with the plan file as next step.

## Template

```markdown
---
type: test-plan
id: <project>/<feature-kebab>
status: draft # draft → reviewed (tester OK) → implemented (specs written) → obsolete
source: '<story id, Confluence URL or "User request: …">'
environment: <env>
specs: [] # filled by /write-test
sessions: [] # exploration reports this plan comes from, e.g. qa/sessions/2026-12-14-login/report.md
created: <yyyy-mm-dd>
---

# Test plan: <Feature>

Base URL: <baseUrl>

## Scenarios

| #   | Test title (it)   | Tags   | Spec file                                     | Preconditions           | Steps (business language) | Expected result |
| --- | ----------------- | ------ | --------------------------------------------- | ----------------------- | ------------------------- | --------------- |
| 1   | lets a customer … | @smoke | spec/web/<domain>/<capability>/<file>.spec.ts | logged in as `customer` | …                         | …               |

## Building blocks

- Reuse: <existing tasks / elements / cova-core blocks>
- New page elements: <Page> → <elements and the selector found in the snapshot>
- New tasks: <TaskName(params)> – <what it does>
- Test data: <Builder / testData / fixed demo data>

## Open questions

- …

Confidence: <1-10>
```
