# Getting started

COVA is a test automation framework for web applications and their APIs. It combines
[Serenity/JS](https://serenity-js.org) – and its Screenplay Pattern – with [Playwright Test](https://playwright.dev)
and adds what real projects need on top: multiple test environments, secrets handling, an Oracle database ability,
accessibility checks, reports and a CLI.

![One actor – web, API and database in one scenario](./images/architecture.svg)

In a hurry? The [Quick start](./quick-start) gets you to a green test in 5 minutes. To learn COVA step by step, follow
[Your first week](./learning-path); unknown words are explained in the [glossary](./glossary).

## Requirements

- Node.js 22 or 24 (Serenity/JS does not support other versions yet)
- For database tests: an Oracle database, e.g. via Docker
- No Java – the Serenity/JS HTML report is generated in Node.js

## Repository layout

```
packages/core/          @comdirect-qa/cova-core – the framework, independent of any application under test
packages/engine/        @comdirect-qa/cova-engine – the command layer behind cova and COVA Studio
packages/server/        @comdirect-qa/cova-server – the local server of COVA Studio
packages/cli/           @comdirect-qa/cova-cli  – the cova command
projects/demo/          reference project against public demo applications (web, accessibility, API)
docs/                   this documentation
```

Each application under test gets its own project in `projects/`. Projects only contain what is specific to the
application: environments, page elements, tasks, questions and specs.

## Try the reference project

```sh
npm install
npx playwright install chromium
npm test
```

`npm test` builds the packages and runs the demo project against its default environment.
Open the report with:

```sh
cd projects/demo
npx cova report
```

## Create a project for your application

```sh
npx cova new project shop --base-url https://shop.example.com/ --api-url https://api.shop.example.com/
npm install                       # links the new project into the workspace
cd projects/shop
npx cova doctor                 # validates environments and secrets
npx cova run                    # runs the generated smoke tests
```

The generated project contains:

| File                    | Purpose                                                              |
| ----------------------- | -------------------------------------------------------------------- |
| `playwright.config.ts`  | `defineCovaConfig({ environments })` – projects, reporters, timeouts |
| `environments/local.ts` | the first environment; add more with `cova new stage`                |
| `spec/web`, `spec/api`  | example specs; add more with `cova new spec`                         |
| `src/screenplay/`       | your page elements, tasks and questions                              |
| `.env.example`          | names of the secrets the environments need                           |

### Title and Octane

The `cova` entry in the project's `package.json` says how COVA Studio shows the project and whether it belongs to
Octane. The folder name stays the name for the CLI (`-p`), paths and Jenkins.

```json
"cova": {
  "title": "Demoprojekt",
  "octane": false
}
```

| Field    | Meaning                                                                                                                                                                                                         |
| -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `title`  | display name in COVA Studio and the menus of the CLI; without it the folder name                                                                                                                                |
| `octane` | `false`: the project is not connected to Octane – Studio hides publishing and the Octane filter, a ticket has no Publish step, and `cova octane push` sends nothing. Leave it out for every project of the bank |

Next, read about [environments](./environments) and [writing tests](./writing-tests).
