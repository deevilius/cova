# 0004 – Test library in Git, Octane as the official record

- Status: accepted
- Date: 2026-12-18
- Extends: [0002](./0002-qa-artifact-layout.md)

## Context and problem

Test plans (`qa/features/<f>/plan.md`, decision 0002) are written per feature or ticket: once the ticket is done the
plan is history. For an acceptance of a release the bank needs something else – a **regression library**: reusable
test cases, manual and automated, that say what has to work in a business capability (log in, cart, checkout …)
regardless of the ticket that last touched it. The official record of every case that is used in an acceptance is
ALM Octane (evidence obligation), but Octane is a bad place to write and review cases: no diff, no pull request, no
link to the spec that automates a case. Jira tickets carry components and labels, not test case ids, so the cases of a
release have to be found through the capability a ticket touches.

## Options

1. Author and keep the cases in Octane only; COVA links to Octane ids.
2. Cases next to the code in Git, by ticket (`qa/features/<ticket>/cases/…`), Octane fed from there.
3. Cases next to the code in Git, **by business capability**, reviewed in pull requests and **published to Octane**,
   which stays the official record; Jira tickets map to capabilities through components and labels.

## Decision

Option 3. Each case is one Markdown file with front matter, in a folder per capability – the same name as
`src/screenplay/<capability>`:

```text
projects/<p>/qa/library/
  capabilities.yml                    id prefix + capability → Jira components/labels, Confluence pages
  <capability>/<PREFIX>-TC-<nnnn>.md  one test case (manual, automated or both)
```

```yaml
type: test-case
id: SAUCE-TC-0004 # stable, never reused; next free number from the library
title: A customer can order a product
capability: checkout # = folder = src/screenplay/<capability>
kind: automated # manual | automated | both
priority: high # low | medium | high | critical
regression: true
octane: 4711 # set when the case is published to Octane
octaneHash: 3f2a9c… # content hash at the last publish – drift detection
specs: [spec/web/checkout.spec.ts#lets a customer order a product]
status: reviewed # draft → reviewed → published → obsolete
```

The body holds `## Preconditions`, `## Steps`, `## Expected results` and optionally `## Gherkin`. An automated test
names its case with `testCase('SAUCE-TC-0004')` from `@comdirect-qa/cova-core` (a Playwright annotation), so results
can be traced back to the case and, through its `octane` id, to Octane. The ESLint rule `cova/test-case-exists` and
`cova qa check` keep both directions consistent.

| Model                  | Taken over                                                                   |
| ---------------------- | ---------------------------------------------------------------------------- |
| Xray, TestRail, Octane | stable case ids, manual steps with expected results, a test library by area  |
| ISO/IEC/IEEE 29119-3   | test case specification: preconditions, inputs, expected results, priority   |
| Docs-as-code, Spec Kit | Markdown next to the code, reviewed in pull requests, read by the agents     |
| Playwright annotations | the link from a test to its case is data of the test, visible in the reports |

Octane gets a case only through "Publish to Octane" (COVA Studio, with the user's token), which writes `octane` and
`octaneHash` back into the file; the change is committed through a pull request like any other. Results go to Octane
only from Jenkins (`cova octane push`). The parsing and validation of library files are pure functions in
`@comdirect-qa/cova-cli` (`commands/library.ts`), shared by `cova qa check`, `cova qa index` and the Studio server.

## Consequences

- Good: cases are reviewed like code, survive their tickets, link to their specs and back; a release scope can be
  suggested from the Jira components of its tickets; Octane stays the single official record.
- Good: drift between a file and Octane is visible (`octaneHash` differs from the content hash → warning).
- Bad: two places hold a case once it is published; a change in Octane itself is not seen until Studio compares them.
- Bad: ids are numbered per project; two pull requests can take the same next id – `cova qa check` fails on
  duplicates, the second one renumbers.
- Follow-up: `testCase()` in core, ESLint rule, `cova qa check / index`, guide `docs/guide/test-library.md`,
  `.github/instructions/qa.instructions.md`; Studio library screen, publish to Octane and `cova octane push` (plan
  phase 3).
