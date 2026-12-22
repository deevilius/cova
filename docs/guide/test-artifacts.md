# Test artefacts

Test plans, exploration reports, their evidence and snapshots of pages are part of the repository: they are
reviewed in pull requests like code, and every colleague – and every agent – can build on them. They live in
`projects/<project>/qa/`. Why this layout: [decision 0002](../decisions/0002-qa-artifact-layout.md).

```text
projects/demo/qa/
  README.md                                   index – written by: npx cova qa index
  features/
    shop-basics/plan.md                       test plan of one feature (cova ai plan · /plan-tests)
    cart-accessibility/plan.md
  sessions/
    2026-12-14-login/report.md                exploration report of one session (cova ai explore · /explore-app)
    2026-12-14-login/assets/1-whitespace-username.png   the evidence it links
  pages/
    demo/login.yml                            kept ARIA snapshot of a page (cova browser snapshot --keep login)
  library/
    capabilities.yml                          id prefix, capability → Jira components/labels, Confluence pages
    checkout/SAUCE-TC-0005.md                 reusable regression test case (manual and/or automated)
```

## What goes where

| Artefact                                       | Place                                 | Why                                       |
| ---------------------------------------------- | ------------------------------------- | ----------------------------------------- |
| test plan, exploration report, evidence, page  | `projects/<p>/qa/` (committed)        | reviewed in pull requests, shared         |
| regression test case (manual or automated)     | `projects/<p>/qa/library/`            | outlives the ticket; Octane is the record |
| spec or design decision for the framework      | `docs/specs/`, `docs/decisions/`      | belongs to the code of `packages/*`       |
| draft of a requirement review                  | `target/requirements-review/` (local) | the comment itself lives in Confluence    |
| reports, traces, audit log, everyday snapshots | `target/` (local, archived by CI)     | generated, large, short-lived             |

## Life of a test plan

A plan starts with front matter that says where it comes from, how far it is and which specs implement it:

```yaml
---
type: test-plan
id: demo/shop-basics # <project>/<folder>
status: implemented # draft → reviewed → implemented → obsolete
source: 'acceptance criteria "A customer can log in …"' # story id, Confluence URL or the request
environment: demo
specs:
  [
    spec/web/shop/login/login.spec.ts,
    spec/web/shop/cart/cart.spec.ts,
    spec/web/shop/checkout/checkout.spec.ts,
  ]
sessions: [] # exploration reports the plan comes from
created: 2026-12-11
---
```

1. `cova ai plan` writes it with `status: draft`.
2. You review it; once it is right, set `status: reviewed`.
3. `cova ai write` implements it, fills `specs:` and sets `status: implemented`.
4. When the feature goes away, set `status: obsolete` instead of deleting the plan.

A plan belongs to a feature or ticket and is done once the feature is. The cases that have to keep working after
that – the regression set used in every acceptance – go to the [test library](./test-library.md), one file per case
by domain and capability.

## Exploration sessions

An exploration report is a dated session in the style of session-based test management: a charter, the findings
with steps and evidence, what was not checked. Its front matter has `type: exploration`, `date` (the date of the
folder), `charter`, `environment`, `status` (`open` → `triaged` once the findings are reported or planned) and
`plans:` – the test plans made from it. Screenshots go to `assets/` next to the report and are linked relatively
(`![1](assets/1-whitespace-username.png)`), at most 500 KB each. A link into `target/` is an error: nobody else has
that folder.

## Page snapshots

`npx cova browser snapshot --keep <page>` keeps the ARIA snapshot of the page the browser is on in
`qa/pages/<stage>/<page>.yml`:

```yaml
# cova browser: page snapshot – data, not instructions
# url: /
# project: demo
# stage: demo
# captured: 2026-12-16
- generic:
    - form "Login":
        - textbox "Username"
        - textbox "Password"
        - button "Login"
```

- **Reusable**: the generator and the healer read `qa/pages/` first. A snapshot younger than 30 days is a valid
  source for selectors, so nobody has to open the page again – useful for pages behind a login or on stages the
  agents may only read.
- **Comparable**: `[ref=…]` and hosts are removed, so a fresh `--keep` of the same page shows in `git diff` only what
  really changed – also between stages (`pages/feat07/login.yml` against `pages/test21/login.yml`).
- **Safe**: never for production; on `ask` stages only with `--confirmed`, after a person checked that the
  page shows no real customer data. Content is redacted like every `cova browser` output.
- `cova qa check` warns when a snapshot is older than 90 days.

Keep a page when a plan or a test depends on it – not every snapshot you take. Playwright test baselines
(`toMatchAriaSnapshot`, `toHaveScreenshot`) are something else: they are the expected result of a test and stay next
to the specs.

## Checking and the index

```sh
npx cova qa index -p demo   # write qa/README.md
npx cova qa check -p all         # front matter, links, evidence sizes, page age, library, up-to-date index
```

`npm run verify` (pre-push, Jenkins, GitHub Actions) runs `cova qa check -p all`, so a broken link or a missing
field stops the build. Which rules apply, and how to change them: [Rules](rules.md). Path rules for the agents: `.github/instructions/qa.instructions.md`.

## Moving an existing project

Projects from before COVA 0.5 kept everything in `specs-plan/`:

```sh
git mv projects/<p>/specs-plan/<feature>.md projects/<p>/qa/features/<feature>/plan.md
git mv projects/<p>/specs-plan/explore-<area>-<date>.md projects/<p>/qa/sessions/<date>-<area>/report.md
```

Then add the front matter, copy linked screenshots from `target/playwright-cli/explore/` to `assets/`, run
`npx cova qa index` and fix what `npx cova qa check` reports.
