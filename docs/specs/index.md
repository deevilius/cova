# Specs

Feature specs for changes to the framework itself (`packages/*`, the CLI, the rules for the agents). A spec says
**what** should change and **why**, before anyone writes code – for test plans of an application see
[Test artefacts](../guide/test-artifacts.md).

One folder per feature: `docs/specs/NNNN-<feature-kebab>/spec.md` (next free number), optionally `plan.md` (how:
files, steps) and `tasks.md` (checklist). Decisions the spec needs go to [decisions](../decisions/index.md).

## All specs

| Spec                                                            | Status | Folder                                          |
| --------------------------------------------------------------- | ------ | ----------------------------------------------- |
| 0001 – COVA as a quality engineering platform (vision and plan) | draft  | `docs/specs/0001-quality-engineering-platform/` |

## Template

```markdown
# NNNN – <Feature>

- Status: draft | accepted | implemented | dropped
- Date: <yyyy-mm-dd>
- Issue / PR: <link>

## Problem

<Who has which problem today? Facts, examples.>

## Goal

<What is true once this is done?>

## Acceptance criteria

1. <observable behaviour>

## Not in scope

- …

## Open questions

- …
```
