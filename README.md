# COVA

> **COVA** – the comdirect validation engine. Think of it as the onboard computer that checks every system before launch.

Internal test automation framework of the comdirect QA – built on [Serenity/JS](https://serenity-js.org)
(Screenplay Pattern) and [Playwright Test](https://playwright.dev). Web, API, Oracle database, hybrid and
accessibility tests with one actor, stages with production guard rails, redacted reports and the `cova` CLI.
Not for publication.

## Documentation

**The documentation is a website** – this file only gets you there. It is built from the Markdown in
[`docs/`](docs/), so GitHub shows the same pages without styling.

```sh
npm install
npx cova docs            # opens the documentation offline in your browser (npx cova docs start: the quick start)
npm run docs             # the same with live reload while you write documentation, http://localhost:5173
```

| Start here                                                                                                |                                                     |
| --------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| [Quick start](docs/guide/quick-start.md)                                                                  | first green test in 5 minutes                       |
| [Your first week](docs/guide/learning-path.md)                                                            | learning path for testers new to COVA               |
| [Getting started](docs/guide/getting-started.md)                                                          | what COVA is, repository layout, your own project   |
| [comdirect](docs/guide/comdirect.md)                                                                      | stages, tags, test customers of the bank            |
| [AI assistant](docs/guide/ai-assistant.md)                                                                | Copilot rulebook, agents, `cova ai`, `cova browser` |
| [CLI](docs/cli.md)                                                                                        | every `cova` command                                |
| [Workstation & Jenkins setup](docs/contributing/workstation-setup.md)                                     | moving to the work PC (`npm run export-bundle`)     |
| [Contributing](CONTRIBUTING.md) · [Releasing](docs/contributing/releasing.md) · [Changelog](CHANGELOG.md) | changes to the framework, versions                  |

## Repository

| Path                                                    | Content                                                                                               |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| [`packages/`](packages)                                 | the framework: `core`, `comdirect`, `confluence`, `integrations`, `engine`, `server`, `cli`, `studio` |
| [`projects/saucedemo`](projects/saucedemo)              | reference: web, hybrid and accessibility tests                                                        |
| [`projects/restful-booker`](projects/restful-booker)    | reference: API tests                                                                                  |
| `projects/comdirect-*`, `projects/protrader`            | the bank's applications (skeletons until the work PC)                                                 |
| [`docs/`](docs)                                         | source of the documentation website                                                                   |
| [`.github/`](.github/copilot-instructions.md)           | rulebook, skills and agents for GitHub Copilot                                                        |
| `Jenkinsfile`, [`.github/workflows`](.github/workflows) | Jenkins pipeline, GitHub Actions CI                                                                   |
