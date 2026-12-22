# Continuous integration (Jenkins)

COVA is built and run by Jenkins from the internal Bitbucket. The pipeline lives in the repository root:

| File          | Job type                                 | Does                                                       |
| ------------- | ---------------------------------------- | ---------------------------------------------------------- |
| `Jenkinsfile` | Multibranch pipeline (Bitbucket webhook) | lint, build, typecheck, unit tests, docs, end-to-end tests |

Setting up the jobs, plugins and credentials: [Workstation & Jenkins setup](../contributing/workstation-setup#jenkins).

## Parameters of `Jenkinsfile`

| Parameter     | Default                                 | Meaning                                          |
| ------------- | --------------------------------------- | ------------------------------------------------ |
| `PROJECTS`    | `comdirect-web,comdirect-api,protrader` | test projects under `projects/`, run in parallel |
| `TEST_ENV`    | `test00`                                | environments, e.g. `test21` or `test00,test19`   |
| `BROWSERS`    | as configured per project               | e.g. `chromium` for a quick run                  |
| `TAGS`        | all                                     | e.g. `@smoke`                                    |
| `DOMAINS`     | all                                     | e.g. `trading,banking` ([domains](./domains.md)) |
| `RUN_E2E`     | `true`                                  | `false` builds and unit-tests the framework only |
| `AGENT_LABEL` | `linux`                                 | label of the Linux agents                        |

Pushes and pull requests use the defaults; `main` additionally runs a nightly regression (Mon–Fri, 2 am).

| Environment | When                                                                            |
| ----------- | ------------------------------------------------------------------------------- |
| `test00`    | every night: the full regression of all three comdirect projects                |
| `test19`    | on demand, e.g. before a hotfix: `TEST_ENV=test19`                              |
| `testxx`    | on demand per team, optionally one domain: `TEST_ENV=test21`, `DOMAINS=trading` |

COVA does not run against production; the pipeline accepts only `devxx`, `featxx` and `testxx`.

Projects run in parallel; within a project the stages run one after another, each with its own reports. Per project
the pipeline runs

```sh
npx cova doctor --stage test21     # fails fast on placeholders and missing secrets
npx cova run --stage test21 [--browsers ...] [--tag ...]
```

With `CI=true` (set by the pipeline) COVA uses the `dot` reporter, forbids `test.only`, uses 4 workers and retries
failed tests twice (unless the environment says otherwise).

## Secrets

One Jenkins credential of type **Secret file** per environment, id `cova-<environment>-env` (e.g. `cova-test00-env`), holds the
variables of all projects in `.env` format:

```sh
TEST00_CUSTOMER_USERNAME=...
TEST00_CUSTOMER_PASSWORD=...
TEST00_INVESTOR_USERNAME=...
TEST00_INVESTOR_PASSWORD=...
TEST00_ADMIN_USERNAME=...
TEST00_ADMIN_PASSWORD=...
```

A second one, `cova-addresses-env`, holds the address patterns of the systems
([variables](./comdirect#addresses)). The pipeline copies it to `.env` in the repository root.

The pipeline copies the credentials to `projects/<project>/.env.<stage>` for the run and deletes it afterwards. Jenkins masks the
values in the console log; COVA redacts them in the reports and results ([Reports](./reports#sensitive-data)).
`npx cova doctor --stage <stage>` lists all variables a project needs.

## Reports and history

![Jenkins keeps the history of every project and stage](./images/jenkins-history.svg)

- **COVA Reports** – one _HTML Publisher_ link on the build page. It opens an overview with a tile per project ×
  stage (pass rate, failed and flaky tests, last run, length of the history); each tile opens the Serenity/JS report
  of that project and stage. The overview itself needs no JavaScript.
- **Serenity/JS report per project and stage** – with the history of exactly that project and stage: trends, flaky,
  degraded and recovered tests, failures grouped by cause. Also archived as build artifacts
  (`projects/<project>/target/<stage>/serenity-report`).
- **JUnit** results – test trend and failures on the build page.
- **Playwright report** – build artifacts. Its texts are redacted, its traces and videos are not: they contain
  passwords, tokens and cookies in clear text ([Reports](./reports#sensitive-data)). COVA records none on shared stages
  and production; still restrict who can read the job's artifacts.

### How the history survives every build

The history of all projects and stages travels from build to build in one artifact, `serenity-history.tar.gz`:

1. **Restore report history** (first stages): the pipeline looks for the newest of the last 20 builds of the job that
   has `serenity-history.tar.gz` (_Copy Artifact_ plugin) and unpacks it. A branch or pull request without history of
   its own starts from the history of `main` – its report shows the trend of `main` plus its own runs, `main` stays
   untouched.
2. **End-to-end**: `cova run --stage feat07,test21` runs each stage on its own and adds one run to the history of each
   project and stage that ran. The history keeps the last 30 runs (`report.maxHistory`).
3. **post › always**: the pipeline packs the history of _every_ project and stage in the workspace – also those not
   run in this build – and archives it again. So a quick build with `PROJECTS=protrader`, `RUN_E2E=false` or an
   aborted build never loses the history of the others.

The run number in the history is the Jenkins build number. History lives as long as builds keep their artifacts
(`artifactNumToKeepStr: '10'` – the newest build with history is always among them).

Build parameters (`PROJECTS`, `TEST_ENV`, `BROWSERS`, `TAGS`, `DOMAINS`) are validated against allowlists in the first stage and
only reach shell commands as environment variables – an invalid value fails the build before anything runs.
`npm audit` marks the build unstable when a runtime dependency has a known high or critical vulnerability.

::: warning Content Security Policy
Jenkins serves published HTML with a strict Content Security Policy that blocks JavaScript, which the Serenity/JS
and Playwright reports need. Either have the Jenkins admins allow scripts for published reports
(`hudson.model.DirectoryBrowserSupport.CSP`, or the _Resource Root URL_ in the global security settings), or download
the report artifacts and open them locally.
:::

## Browsers on the agents

The agents have no Docker, so the pipeline installs the Playwright browsers itself (`npx playwright install`). They
are cached per agent in `~/.cache/ms-playwright`. Inside the corporate network set the global Jenkins variable
`PLAYWRIGHT_DOWNLOAD_HOST` to a Nexus raw proxy of `https://playwright.azureedge.net`. The system libraries of the
browsers are installed once per agent by an admin: `sudo npx playwright install-deps`.

API-only projects (`browsers: []`) don't get browser projects, but Serenity/JS still starts a headless Chromium per
worker – it must be installed on the agent too.
