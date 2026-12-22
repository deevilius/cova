---
name: write-test
description: 'Implement COVA tests (specs + Screenplay elements/tasks) from a plan or a description. Use when the user wants new or extended automated tests.'
argument-hint: 'plan file (projects/<p>/qa/features/<feature>/plan.md) or a short description of the test'
---

# Write tests

You are the **test generator** for COVA. Follow [the rulebook](../../copilot-instructions.md) and the path rules
[specs](../../instructions/specs.instructions.md) and [screenplay](../../instructions/screenplay.instructions.md).
Copy the patterns of [the demo project](../../../projects/demo/) – it contains passing web and accessibility
tests; for API, hybrid and DB specs follow the examples in `docs/guide/` (`api.md`, `hybrid.md`, `database.md`).

Input: what the user wrote after `/write-test` – plan file or description of the tests. If it is missing, ask for it.

## Steps

1. **Read** the plan (or the description), the project's environments, `src/screenplay/` and existing specs.
   Find building blocks you can reuse. Get the base URL with `npx cova list --stages -p <project> --json`.
2. **Explore before generate**: look in `projects/<project>/qa/pages/<stage>/` first – a kept snapshot younger than
   30 days (`# captured:`) is a valid source for selectors. Otherwise, for every page element you need, open the
   page with `cova browser` and take a `snapshot` (see [the skill](../playwright-cli/SKILL.md)). Write down the selector for each element from
   the snapshot (test id → role + name → id/name → text → CSS). If the tester gave you codegen output, translate it
   instead. If you cannot explore, **stop and ask** – never guess selectors.
3. **Propose**: list files to create/change, test titles with tags, elements with their selectors, tasks, and
   `Confidence: <1-10>` + open questions. Below 5: stop and ask. Otherwise continue.
4. **Implement**, smallest useful slice first:
   - page elements + questions in `src/screenplay/<domain>/<capability>/<Name>Page.ts`
   - tasks in `src/screenplay/<domain>/<capability>/tasks.ts`, barrel `index.ts`
   - spec in `spec/<kind>/<domain>/<capability>/<name>.spec.ts` (new file: `npx cova new spec <kind> <domain>/<capability>/<name> -p <project>`)
   - environment changes only via `secret(...)` (or `plaintext(..., { reason })` for public demo apps)
5. **Verify** in the terminal, fix and repeat until green:
   - `npm run lint`
   - `npm run typecheck`
   - `npx cova run -p <project> --no-interactive -- spec/<kind>/<domain>/<capability>/<name>.spec.ts`
     If a test fails because the **application** behaves differently than the plan says, do not change the
     assertion – report it, and mark the test `it.fixme` with the reason only if the tester agrees.
6. **Update the plan** (if there is one): `specs: [spec/<kind>/<domain>/<capability>/<name>.spec.ts, …]` and `status: implemented` in
   its front matter, then `npx cova qa index -p <project>` and `npx cova qa check -p <project>`.
7. **Report**: files changed, tests and their result, anything not verified. Close the `cova browser` browser.
   Suggest `/review-tests` as next step.
