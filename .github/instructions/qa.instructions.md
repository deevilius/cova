---
applyTo: 'projects/*/qa/**'
description: 'Where COVA test artefacts go (plans, exploration reports, evidence, page snapshots) and their front matter'
---

# Test artefacts in `qa/`

The layout and why: `docs/decisions/0002-qa-artifact-layout.md`, the guide: `docs/guide/test-artifacts.md`.

```text
projects/<p>/qa/
  README.md                                  index – never edit, run: npx cova qa index -p <p>
  features/<feature-kebab>/plan.md           test plan            (/plan-tests, cova-planner)
  features/<feature-kebab>/assets/           pictures the plan links
  sessions/<yyyy-mm-dd>-<area-kebab>/report.md   exploration report   (/explore-app, cova-explorer)
  sessions/<yyyy-mm-dd>-<area-kebab>/assets/     the screenshots the report links
  pages/<stage>/<page-kebab>.yml             kept ARIA snapshot (npx cova browser snapshot --keep <page>)
```

## Rules

- Nothing else in `qa/`. One plan per feature folder, one report per session folder.
- Every plan and report starts with front matter (templates in the `plan-tests` and `explore-app` skills):
  - plan: `type: test-plan`, `id: <project>/<folder>`, `status` (`draft` → `reviewed` → `implemented` → `obsolete`),
    `source`, `environment`, `specs: [...]` (paths from the project, must exist; required once `implemented`),
    `sessions: [...]`, `created: yyyy-mm-dd`
  - report: `type: exploration`, `id: <project>/<folder>`, `date` (= the folder's date), `charter`, `environment`,
    `status` (`open` → `triaged`), `plans: [...]`
- Evidence is committed next to the file in `assets/` and linked relatively. Never link `target/` – it is
  git-ignored. At most 500 KB per file: crop screenshots to what matters.
- Page snapshots only through `cova browser snapshot --keep <page>`, never written by hand, never of production, no
  real customer data. Replace one when it is older than 30 days and a selector depends on it.
- Not here: test results, reports, traces (`target/`), drafts of requirement reviews (`target/requirements-review/`,
  the comment lives in Confluence), secrets of any kind.
- After every change: `npx cova qa index -p <project>` and `npx cova qa check -p <project>`.
