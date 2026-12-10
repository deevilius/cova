# Tyrell

Test automation for any web application and its API – built on [Serenity/JS](https://serenity-js.org)
(Screenplay Pattern) and [Playwright Test](https://playwright.dev).

- **Web, API, Oracle database and hybrid scenarios** with one actor
- **Any number of test environments** – typed, validated, secrets only from environment variables
- **Environment × browser matrix** as Playwright projects (`staging-chromium`, `prod-api`, …)
- **Accessibility checks** (WCAG, axe-core) as Screenplay building blocks
- **Living documentation** – Serenity/JS HTML report with history and trends (no Java), Playwright report, JUnit
- **`tyrell` CLI** – scaffold projects, environments and specs, check secrets, run tests

## Quick start

```sh
npm install
npx playwright install chromium
npm test                 # builds the packages and runs projects/example
npm run docs             # documentation at http://localhost:5173
```

New project for your application:

```sh
npx tyrell init projects/shop --base-url https://shop.example.com/ --api-url https://api.shop.example.com/
npm install
cd projects/shop && npx tyrell doctor && npx tyrell run
```

## Repository

| Path                                   | Content                                                |
| -------------------------------------- | ------------------------------------------------------ |
| [`packages/core`](packages/core)       | `@tyrell/core` – the framework                         |
| [`packages/cli`](packages/cli)         | `@tyrell/cli` – the `tyrell` command                   |
| [`projects/example`](projects/example) | example project and template                           |
| [`docs`](docs)                         | documentation site (VitePress + TypeDoc API reference) |

## Documentation

Guides, CLI reference and API reference live in [`docs/`](docs) and are published to GitHub Pages by the `docs`
workflow. Start with [Getting started](docs/guide/getting-started.md).

## Versioning

Versions and changelogs are managed with [Changesets](https://github.com/changesets/changesets): see
[CONTRIBUTING.md](CONTRIBUTING.md) and [Releasing](docs/contributing/releasing.md).
