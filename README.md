# Voight

> Named after the Voight-Kampff test – the test that tells the real from the artificial.

Internal test automation framework of the comdirect QA – built on [Serenity/JS](https://serenity-js.org)
(Screenplay Pattern) and [Playwright Test](https://playwright.dev). Not for publication.

- **Web, API, Oracle database and hybrid scenarios** with one actor
- **Stages `dev`, `int`, `abn`, `prod`** – typed, validated, secrets only from environment variables or Jenkins
- **Production guard rails** – only `@prod-safe` tests in production, never `@destructive` ones, read-only databases
- **Sensitive data redacted** in reports – passwords, PINs, TANs, tokens, cookies, secrets
- **Accessibility checks** (BFSG, WCAG 2.1 AA, axe-core) as Screenplay building blocks
- **Living documentation** – Serenity/JS HTML report with history and trends per project and stage (no Java),
  Playwright report, JUnit – on Jenkins as one overview page
- **`voight` CLI** (short: `vk`) – interactive menu, run, debug, record, scaffold, check setup and secrets
- **Jenkins, Bitbucket, Nexus** – pipelines for tests and releases

**Documentation:** `npx vk docs` opens it offline in your browser – start with `npx vk docs start`. Or read the
Markdown in [`docs/guide`](docs/guide/quick-start.md) directly.

![One actor – web, API and database in one scenario](docs/guide/images/architecture.svg)

## Quick start

```sh
npm install
npx playwright install chromium
npm test                 # builds the packages and runs projects/example against public demo sites
npx vk                   # menu: run, debug, reports, docs …
npm run docs             # documentation with live reload at http://localhost:5173
```

## Repository

| Path                                               | Content                                                         |
| -------------------------------------------------- | --------------------------------------------------------------- |
| [`packages/core`](packages/core)                   | `@comdirect-qa/voight-core` – the framework                     |
| [`packages/comdirect`](packages/comdirect)         | `@comdirect-qa/voight-comdirect` – stages, tags, test customers |
| [`packages/cli`](packages/cli)                     | `@comdirect-qa/voight-cli` – the `voight` command               |
| [`projects/comdirect-web`](projects/comdirect-web) | tests of the comdirect website (skeleton)                       |
| [`projects/comdirect-api`](projects/comdirect-api) | tests of the comdirect API (skeleton)                           |
| [`projects/protrader`](projects/protrader)         | tests of Protrader (skeleton)                                   |
| [`projects/example`](projects/example)             | reference project against public demo sites                     |
| [`projects/saucedemo`](projects/saucedemo)         | worked example of the AI (Copilot) workflow                     |
| [`.github`](.github)                               | GitHub Copilot rulebook, skills and agents                      |
| [`docs`](docs)                                     | documentation site (VitePress + TypeDoc API reference)          |
| `Jenkinsfile`, `Jenkinsfile.release`               | Jenkins pipelines                                               |

## AI assistant

GitHub Copilot (VS Code and IntelliJ) follows the Voight rulebook in [`.github/`](.github/copilot-instructions.md) and
offers guided workflows: `/plan-tests`, `/write-test`, `/fix-test`, `/review-tests`. No MCP – pages are explored with
`playwright-cli`. See [AI assistant](docs/guide/ai-assistant.md).

## Moving to the work PC

`npm run export-bundle` writes the whole repository into one Git bundle file. Importing it, pushing to Bitbucket,
Nexus, certificates, proxy and Jenkins: [Workstation & Jenkins setup](docs/contributing/workstation-setup.md).

## Documentation and versioning

Start with [Getting started](docs/guide/getting-started.md) and [comdirect](docs/guide/comdirect.md). Versions and
changelogs are managed with Changesets and published to Nexus – see [CONTRIBUTING.md](CONTRIBUTING.md) and
[Releasing](docs/contributing/releasing.md).
