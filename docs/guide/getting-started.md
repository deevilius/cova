# Getting started

Tyrell is a test automation framework for web applications and their APIs. It combines
[Serenity/JS](https://serenity-js.org) – and its Screenplay Pattern – with [Playwright Test](https://playwright.dev)
and adds what real projects need on top: multiple test environments, secrets handling, an Oracle database ability,
accessibility checks, reports and a CLI.

## Requirements

- Node.js 22 or 24 (Serenity/JS does not support other versions yet)
- For database tests: an Oracle database, e.g. via Docker
- No Java – the Serenity/JS HTML report is generated in Node.js

## Repository layout

```
packages/core/      @comdirect-qa/tyrell-core – the framework, independent of any application under test
packages/cli/       @comdirect-qa/tyrell-cli  – the tyrell command
projects/example/   example project and template for your own projects
docs/               this documentation
```

Each application under test gets its own project in `projects/`. Projects only contain what is specific to the
application: environments, page elements, tasks, questions and specs.

## Try the example project

```sh
npm install
npx playwright install chromium
npm test
```

`npm test` builds the packages and runs the example project against its default environment.
Open the report with:

```sh
cd projects/example
npx tyrell report
```

## Create a project for your application

```sh
npx tyrell init projects/shop --base-url https://shop.example.com/ --api-url https://api.shop.example.com/
npm install                       # links the new project into the workspace
cd projects/shop
npx tyrell doctor                 # validates environments and secrets
npx tyrell run                    # runs the generated smoke tests
```

The generated project contains:

| File                    | Purpose                                                                |
| ----------------------- | ---------------------------------------------------------------------- |
| `playwright.config.ts`  | `defineTyrellConfig({ environments })` – projects, reporters, timeouts |
| `environments/local.ts` | the first environment; add more with `tyrell new env`                  |
| `spec/web`, `spec/api`  | example specs; add more with `tyrell new spec`                         |
| `src/screenplay/`       | your page elements, tasks and questions                                |
| `.env.example`          | names of the secrets the environments need                             |

Next, read about [environments](./environments) and [writing tests](./writing-tests).
