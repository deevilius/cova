---
applyTo: 'projects/*/qa/**'
description: 'Where COVA test artefacts go (plans, exploration reports, evidence, page snapshots, test library) and their front matter'
---

# Test artefacts in `qa/`

The layout and why: `docs/decisions/0002-qa-artifact-layout.md` and `docs/decisions/0004-test-library-in-git-octane-as-record.md`,
the guides: `docs/guide/test-artifacts.md` and `docs/guide/test-library.md`.

```text
projects/<p>/qa/
  README.md                                  index – never edit, run: npx cova qa index -p <p>
  features/<feature-kebab>/plan.md           test plan            (/plan-tests, cova-planner)
  features/<feature-kebab>/assets/           pictures the plan links
  sessions/<yyyy-mm-dd>-<area-kebab>/report.md   exploration report   (/explore-app, cova-explorer)
  sessions/<yyyy-mm-dd>-<area-kebab>/assets/     the screenshots the report links
  pages/<stage>/<page-kebab>.yml             kept ARIA snapshot (npx cova browser snapshot --keep <page>)
  library/capabilities.yml                   id prefix, and the domains or the shared catalog requirements/domains.yml
  library/<domain>/<capability>/<PREFIX>-TC-<nnnn>.md   one regression test case (manual, automated or both)
```

## Rules

- Nothing else in `qa/`. One plan per feature folder, one report per session folder.
- Every plan and report starts with front matter (templates in the `plan-tests` and `explore-app` skills):
  - plan: `type: test-plan`, `id: <project>/<folder>`, `status` (`draft` → `reviewed` → `implemented` → `obsolete`),
    `source`, `environment`, `specs: [...]` (paths from the project, must exist; required once `implemented`),
    `sessions: [...]`, `created: yyyy-mm-dd`
  - report: `type: exploration`, `id: <project>/<folder>`, `date` (= the folder's date), `charter`, `environment`,
    `status` (`open` → `triaged`), `plans: [...]`
- Library case (`library/<domain>/<capability>/<id>.md`): `type: test-case`, `id` (= file name, `<PREFIX>-TC-<nnnn>`, next
  free number, never reused), `title`, `capability` (= folder = `src/screenplay/<domain>/<capability>`, listed in
  `capabilities.yml` or its catalog), `kind` (`manual` | `automated` | `both`), `priority` (`low` | `medium` | `high` | `critical`),
  `regression` (`true` | `false`), `specs: [spec/<kind>/<domain>/<capability>/<file>.spec.ts#<exact test title>]`, `status` (`draft` →
  `reviewed` → `published` → `obsolete`). Body: `## Preconditions`, `## Steps` (numbered), `## Expected results`,
  optional `## Gherkin`. Never write `octane`, `octaneKind` or `octaneHash` by hand – the publish to Octane sets them. New cases are
  `draft`; never set `published` yourself.
- An automated case and its test point at each other: `specs:` in the case, `annotation: [testCase('<id>')]` (from
  `@comdirect-qa/cova-core`) on the `it(...)`. Steps in business language, no selectors.
- A project may add fields and sections, or change limits, in `cova.rules.ts`: `npx cova qa rules -p <p>` lists what
  applies and wins over this file. Never change `cova.rules.ts` or `rules/` yourself – propose it to the user.
- Evidence is committed next to the file in `assets/` and linked relatively. Never link `target/` – it is
  git-ignored. At most 500 KB per file: crop screenshots to what matters.
- Page snapshots only through `cova browser snapshot --keep <page>`, never written by hand, never of production, no
  real customer data. Replace one when it is older than 30 days and a selector depends on it.
- Not here: test results, reports, traces (`target/`), drafts of requirement reviews (`target/requirements-review/`,
  the comment lives in Confluence), secrets of any kind.
- After every change: `npx cova qa index -p <project>` and `npx cova qa check -p <project>`.
