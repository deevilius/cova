# 0002 – Layout of test artefacts (`projects/<p>/qa/`)

- Status: accepted
- Date: 2026-12-16

## Context and problem

The COVA agents create more and more artefacts: test plans (`cova ai plan`), exploration reports (`cova ai explore`),
screenshots and ARIA snapshots of pages. Until now plans and reports were mixed in `projects/<p>/specs-plan/` and only
told apart by an `explore-` prefix. Reports linked screenshots in the git-ignored `target/`, so the evidence was gone
for everyone else. No file said whether a plan was reviewed or implemented, or which specs it led to. Page snapshots
piled up as `target/playwright-cli/page-<timestamp>.yml` without page, URL or stage, and nobody could reuse them.

## Options

1. Keep `specs-plan/` and only add naming rules.
2. One folder per artefact type (`qa/plans/`, `qa/explorations/`, …).
3. One folder per feature for plans, one per session for explorations, curated page snapshots per stage – each with
   front matter for status and traceability, checked by a script.

## Decision

Option 3. It follows established practice:

| Model                                | Taken over                                                              |
| ------------------------------------ | ----------------------------------------------------------------------- |
| GitHub Spec Kit, Kiro specs          | one folder per feature, Markdown next to the code, read by the agents   |
| Playwright Test Agents               | a Markdown test plan as the input of the generator                      |
| Session-based test management (SBTM) | an exploration is a dated session with a charter, findings and evidence |
| ISO/IEC/IEEE 29119-3                 | separate document types (plan, report) with a status and trace links    |
| Xray, TestRail                       | stable ids and links story ↔ plan ↔ spec                                |

```text
projects/<p>/qa/
  README.md                           index, generated (npm run qa:index)
  features/<feature>/plan.md          test plan (front matter: status, source, specs …)
  features/<feature>/assets/          optional pictures of the plan
  sessions/<yyyy-mm-dd>-<area>/report.md   exploration report
  sessions/<yyyy-mm-dd>-<area>/assets/     the screenshots the report links
  pages/<stage>/<page>.yml            curated ARIA snapshots (cova browser snapshot --keep <page>)
```

What goes where:

| Artefact                                      | Place                                 | Why                               |
| --------------------------------------------- | ------------------------------------- | --------------------------------- |
| test plan, exploration report, evidence, page | `projects/<p>/qa/` (committed)        | reviewed in pull requests, shared |
| framework spec, design decision               | `docs/specs/`, `docs/decisions/`      | belongs to the code of `packages` |
| draft of a requirement review                 | `target/requirements-review/` (local) | the comment lives in Confluence   |
| reports, traces, audit log, raw snapshots     | `target/` (local, archived by CI)     | generated, large, short-lived     |

Page snapshots are committed only on purpose (`--keep`), never for a production stage, with `[ref=…]` and the host
removed so that a diff shows real changes of the page. Playwright test baselines (`toMatchAriaSnapshot`,
`toHaveScreenshot`) are not page snapshots in this sense; they stay next to the specs.

## Consequences

- Good: plans, reports and evidence can be reviewed and reused by everyone; the generator and the healer can start
  from a committed page snapshot; `npm run lint` checks front matter, links and sizes.
- Bad: breaking change for existing projects – `specs-plan/` has to be moved (see [Test artefacts](../guide/test-artifacts.md#moving-an-existing-project)).
- Follow-up: CLI (`cova ai` next steps, `cova browser snapshot --keep`), skills and agents, `cova qa check / index`,
  guide page `docs/guide/test-artifacts.md`.
