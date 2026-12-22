# Decisions

Architecture decision records (ADRs) of COVA: one file per decision that shapes the framework, the CLI or the
repository, written in the [MADR](https://adr.github.io/madr/) format. A decision is never edited away – a later one
supersedes it and both stay.

| #                                                      | Decision                                                     | Status                    |
| ------------------------------------------------------ | ------------------------------------------------------------ | ------------------------- |
| [0001](./0001-record-architecture-decisions.md)        | Record architecture decisions                                | accepted                  |
| [0002](./0002-qa-artifact-layout.md)                   | Layout of test artefacts (`projects/<p>/qa/`)                | accepted                  |
| [0003](./0003-local-web-app.md)                        | COVA Studio: a local web app                                 | accepted                  |
| [0004](./0004-test-library-in-git-octane-as-record.md) | Test library in Git, Octane as the official record           | accepted                  |
| [0005](./0005-copilot-sdk.md)                          | AI sessions through the GitHub Copilot SDK                   | accepted                  |
| [0006](./0006-tester-sync.md)                          | Studio syncs a tester's work to a personal branch            | accepted, amended by 0008 |
| [0007](./0007-studio-along-the-quality-lifecycle.md)   | COVA Studio follows the quality lifecycle of a ticket        | accepted                  |
| [0008](./0008-branching.md)                            | One `main`, short ticket branches, self-updating clones      | accepted                  |
| [0009](./0009-domains.md)                              | One catalog of domains and use cases, folders that follow it | accepted                  |
| [0010](./0010-numbered-environments.md)                | Numbered test environments from a pattern                    | accepted                  |
| [0011](./0011-rules-as-code.md)                        | Rules as modules, configured in code                         | accepted                  |
| [0012](./0012-practice-mode.md)                        | A practice mode with simulated systems                       | accepted                  |
| [0013](./0013-test-history-and-quarantine.md)          | Test history, failure analysis and quarantine                | accepted                  |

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
