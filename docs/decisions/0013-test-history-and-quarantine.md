# 0013 – Test history, failure analysis and quarantine

- Status: accepted
- Date: 2026-12-22
- Deciders: COVA QA

## Context and problem

COVA knew the last run of a project and the totals of earlier runs. It could not say whether a test is unstable, and every
failure looked the same: a bug, a changed page and a stage that was down. Unstable tests were either repaired at once or
made every run red.

## Options

1. **History**: read it from Jenkins, from Octane, or keep it where the tests run.
2. **Failure analysis**: ask an AI, or judge by fixed rules.
3. **Unstable tests**: `test.fixme` in the spec, a tag, or a list with dates outside of the specs.

## Decision

- **History per test on the machine that runs it**, one letter per run, at most 30 runs, below `target/`. It needs no
  connection and no licence. Failures of the environment are kept apart, so they do not make a test look unstable.
- **Fixed rules** on the error message sort a failure into product, test, environment or unclear, with the sign they
  used. They are fast, free, the same for everybody and testable. The agent "Fix tests" still helps with the repair. COVA
  drafts the Jira ticket; a person creates it.
- **`qa/quarantine.json`** with test, reason and last day, at most 30 days ahead. `defineCovaConfig` leaves the tests out,
  so every way to start them behaves the same. After the last day a test runs again by itself.

## Consequences

- Good: a quarantine cannot be forgotten, and it is visible in the review, in `cova run`, in Studio and in `cova qa check`.
- Good: a broken file stops the run instead of silently switching tests off or on.
- Bad: every machine has its own history. A shared one would come from Jenkins; that waits until its job can be reached.
- Bad: rules judge the message, not the cause. The wording says "probably".
