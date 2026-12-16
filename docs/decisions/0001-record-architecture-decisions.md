# 0001 – Record architecture decisions

- Status: accepted
- Date: 2026-12-16

## Context and problem

COVA grows through many small pull requests, more and more of them prepared by AI agents. Why something is the way
it is (a folder layout, a guard rail, a default) lives in chat histories and commit messages and gets lost. New
colleagues and the agents themselves cannot look it up.

## Options

1. Keep explaining decisions in pull requests only – no extra files, but hard to find later.
2. Architecture decision records in the repository – one short Markdown file per decision, reviewed like code.
3. A wiki page in Confluence – reachable for everyone, but not versioned with the code it describes.

## Decision

Option 2: decisions are recorded as ADRs in `docs/decisions/` (MADR format, numbered, never deleted). Larger framework
changes start with a feature spec in `docs/specs/` that names the decisions it needs.

## Consequences

- Good: decisions are versioned and reviewed with the code and part of the documentation site.
- Bad: one more file per significant change.
- Follow-up: `docs/decisions/index.md` (index and template), `docs/specs/index.md`.
