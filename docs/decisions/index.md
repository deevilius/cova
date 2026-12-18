# Decisions

Architecture decision records (ADRs) of COVA: one file per decision that shapes the framework, the CLI or the
repository, written in the [MADR](https://adr.github.io/madr/) format. A decision is never edited away – a later one
supersedes it and both stay.

| #                                                      | Decision                                           | Status   |
| ------------------------------------------------------ | -------------------------------------------------- | -------- |
| [0001](./0001-record-architecture-decisions.md)        | Record architecture decisions                      | accepted |
| [0002](./0002-qa-artifact-layout.md)                   | Layout of test artefacts (`projects/<p>/qa/`)      | accepted |
| [0004](./0004-test-library-in-git-octane-as-record.md) | Test library in Git, Octane as the official record | accepted |

## New decision

Copy the template to `docs/decisions/NNNN-<title-kebab>.md` (next free number), fill it in, add it to the table above and open a
pull request. Status: `proposed` → `accepted` (merged) → later maybe `superseded by NNNN` or `deprecated`.

```markdown
# NNNN – <Title: the decision, not the problem>

- Status: proposed
- Date: <yyyy-mm-dd>
- Deciders: <names or team>

## Context and problem

<What forces a decision? 2–5 sentences, facts only.>

## Options

1. <option> – <one line>
2. <option> – <one line>

## Decision

<The chosen option and why, in one paragraph.>

## Consequences

- Good: …
- Bad: …
- Follow-up: <what has to change, e.g. docs, CLI, rules>
```
