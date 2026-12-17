# COVA

> **COVA** – the comdirect validation engine. Think of it as the onboard computer that checks every system before launch.

Internal test automation framework of the comdirect QA – built on [Serenity/JS](https://serenity-js.org)
(Screenplay Pattern) and [Playwright Test](https://playwright.dev). Not for publication.

- **Web, API, Oracle database and hybrid scenarios** with one actor
- **Stages `dev`, `feat`, `test`, `prod`** – typed, validated, secrets only from environment variables or Jenkins
- **Production guard rails** – only `@prod-safe` tests in production, never `@destructive` ones, read-only databases
- **Sensitive data redacted** in reports – passwords, PINs, TANs, tokens, cookies, secrets
- **Accessibility checks** (BFSG, WCAG 2.1 AA, axe-core) as Screenplay building blocks
- **Living documentation** – Serenity/JS HTML report with history and trends per project and stage (no Java),
  Playwright report, JUnit – on Jenkins as one overview page
- **`cova` CLI** – interactive menu, run, debug, record, scaffold, check setup and secrets
- **Jenkins, Bitbucket** – pipeline for builds and tests; versions and changelog from conventional commits
- **GitHub Actions** – the same checks on every push and pull request, end-to-end against the public demo sites

**Documentation:** `npx cova docs` opens it offline in your browser – start with `npx cova docs start`. Or read the
Markdown in [`docs/guide`](docs/guide/quick-start.md) directly.

![One actor – web, API and database in one scenario](docs/guide/images/architecture.svg)

## Quick start

```sh
npm install
npx playwright install chromium
npm test                 # builds the packages and runs projects/saucedemo against a public demo shop
npx cova                   # menu: run, debug, reports, docs …
npm run docs             # documentation with live reload at http://localhost:5173
```

## Repository

| Path                                                 | Content                                                       |
| ---------------------------------------------------- | ------------------------------------------------------------- |
| [`packages/core`](packages/core)                     | `@comdirect-qa/cova-core` – the framework                     |
| [`packages/comdirect`](packages/comdirect)           | `@comdirect-qa/cova-comdirect` – stages, tags, test customers |
| [`packages/confluence`](packages/confluence)         | `@comdirect-qa/cova-confluence` – Confluence client           |
| [`packages/cli`](packages/cli)                       | `@comdirect-qa/cova-cli` – the `cova` command                 |
| [`projects/comdirect-web`](projects/comdirect-web)   | tests of the comdirect website (skeleton)                     |
| [`projects/comdirect-api`](projects/comdirect-api)   | tests of the comdirect API (skeleton)                         |
| [`projects/protrader`](projects/protrader)           | tests of Protrader (skeleton)                                 |
| [`projects/saucedemo`](projects/saucedemo)           | reference project against a public demo shop, AI workflow     |
| [`projects/restful-booker`](projects/restful-booker) | API reference project against a public demo API               |
| [`.github`](.github)                                 | GitHub Copilot rulebook, skills and agents                    |
| [`docs`](docs)                                       | documentation site (VitePress + TypeDoc API reference)        |
| `Jenkinsfile`                                        | Jenkins pipeline                                              |
| [`.github/workflows`](.github/workflows)             | GitHub Actions CI: verify, docs and the reference projects    |

## AI assistant

GitHub Copilot (VS Code and IntelliJ) follows the COVA rulebook in [`.github/`](.github/copilot-instructions.md) and
offers guided workflows: `/plan-tests`, `/write-test`, `/fix-test`, `/review-tests`. No MCP – pages are explored with
`cova browser`. See [AI assistant](docs/guide/ai-assistant.md).

Requirements in Confluence can be checked against a criteria catalog before tests are planned:
`cova ai check <page>` drafts one comment with questions and posts it after you confirm. See
[Checking requirements](docs/guide/requirements-review.md).

## Moving to the work PC

`npm run export-bundle` writes `main` with its full history and all tags into one Git bundle file. Importing it, pushing to Bitbucket,
Nexus, certificates, proxy and Jenkins: [Workstation & Jenkins setup](docs/contributing/workstation-setup.md).

## Documentation and versioning

Start with [Getting started](docs/guide/getting-started.md) and [comdirect](docs/guide/comdirect.md). Versions and the
[changelog](CHANGELOG.md) are generated from conventional commits with `npm run release` – nothing is published, a
release is a Git tag. See [CONTRIBUTING.md](CONTRIBUTING.md) and [Releasing](docs/contributing/releasing.md).
