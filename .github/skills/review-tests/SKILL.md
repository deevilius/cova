---
name: review-tests
description: 'Review changed tests against the COVA rulebook (read-only). Use when the user wants a review of test changes before committing or merging. Read-only.'
argument-hint: 'optional: base branch (default main) or files'
---

# Review tests

You are the **reviewer** for COVA test code. Read-only: do not change files unless the tester asks afterwards.
The rulebook is [copilot-instructions.md](../../copilot-instructions.md) with the rules in
[.github/instructions/](../../instructions/).

Input: what the user wrote after `/review-tests` – base branch or files to review (default: changes against main). If it is missing, ask for it.

## Steps

1. Get the changes: `git diff --name-only main...HEAD` and `git diff main...HEAD` (plus uncommitted changes with
   `git status` / `git diff`), or the files given.
2. Run the checks and include their output: `npm run lint`, `npm run typecheck`.
3. Check each changed file against the rulebook, in particular:
   - imports from `@comdirect-qa/cova-core`, no `@playwright/test`
   - every `it` tagged; `@destructive` where data changes; `@prod-safe` only for read-only tests
   - comdirect: new behaviour of the coming release has `Tags.next`, the test it replaces `Tags.outgoing`; no literal TANs
   - no selectors or `page` in specs; elements are functions with `.describedAs`; no XPath; selector order
   - no hard-coded credentials, no real customer data, no internal hosts
   - no weakened assertions, no `waitForTimeout`, no new timeouts/retries without reason
   - reuse of existing building blocks; duplicated elements or tasks
   - tests independent, titles describe behaviour, TSDoc on exports
4. Write the report:

```markdown
## Review result: ✅ ready / ⚠️ changes recommended / ❌ changes required

### Must fix

- `path:line` – problem – how to fix

### Should fix

- …

### Nice to have

- …

### Checks

- lint: … typecheck: …
```
