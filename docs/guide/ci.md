# Continuous integration (Jenkins)

Voight is built and run by Jenkins from the internal Bitbucket. Two pipelines live in the repository root:

| File                  | Job type                                 | Does                                                                                    |
| --------------------- | ---------------------------------------- | --------------------------------------------------------------------------------------- |
| `Jenkinsfile`         | Multibranch pipeline (Bitbucket webhook) | lint, build, typecheck, unit tests, docs, changeset check on PRs, end-to-end tests      |
| `Jenkinsfile.release` | Pipeline on `main`, triggered manually   | versions, publish to Nexus, Git tags, push – see [Releasing](../contributing/releasing) |

Setting up the jobs, plugins and credentials: [Workstation & Jenkins setup](../contributing/workstation-setup#jenkins).

## Parameters of `Jenkinsfile`

| Parameter     | Default                                 | Meaning                                          |
| ------------- | --------------------------------------- | ------------------------------------------------ |
| `PROJECTS`    | `comdirect-web,comdirect-api,protrader` | test projects under `projects/`, run in parallel |
| `TEST_ENV`    | `int`                                   | stages, e.g. `int` or `int,abn`                  |
| `BROWSERS`    | as configured per project               | e.g. `chromium` for a quick run                  |
| `TAGS`        | all                                     | e.g. `@smoke`                                    |
| `RUN_E2E`     | `true`                                  | `false` builds and unit-tests the framework only |
| `AGENT_LABEL` | `linux`                                 | label of the Linux agents                        |

Pushes and pull requests use the defaults; `main` additionally runs a nightly regression (Mon–Fri, 2 am).
For a production smoke test after a deployment, start the job with `TEST_ENV=prod` – only `@prod-safe` tests run there.

Projects run in parallel; within a project the stages run one after another, each with its own reports. Per project
the pipeline runs

```sh
npx voight doctor --env int     # fails fast on placeholders and missing secrets
npx voight run --env int [--browsers ...] [--tag ...]
```

With `CI=true` (set by the pipeline) Voight uses the `dot` reporter, forbids `test.only`, uses 4 workers and retries
failed tests twice (unless the environment says otherwise).

## Secrets

One Jenkins credential of type **Secret file** per stage, id `voight-<stage>-env` (e.g. `voight-int-env`), holds the
variables of all projects in `.env` format:

```sh
INT_KUNDE_USERNAME=...
INT_KUNDE_PASSWORD=...
INT_DEPOTKUNDE_USERNAME=...
INT_DEPOTKUNDE_PASSWORD=...
INT_ADMIN_USERNAME=...
INT_ADMIN_PASSWORD=...
```

The pipeline copies it to `projects/<project>/.env.<stage>` for the run and deletes it afterwards. Jenkins masks the
values in the console log; Voight redacts them in the Serenity/JS report ([Reports](./reports#sensitive-data)).
`npx voight doctor --env <stage>` lists all variables a project needs.

## Reports and history

![Jenkins keeps the history of every project and stage](./images/jenkins-history.svg)

- **Voight Reports** – one _HTML Publisher_ link on the build page. It opens an overview with a tile per project ×
  stage (pass rate, failed and flaky tests, last run, length of the history); each tile opens the Serenity/JS report
  of that project and stage. The overview itself needs no JavaScript.
- **Serenity/JS report per project and stage** – with the history of exactly that project and stage: trends, flaky,
  degraded and recovered tests, failures grouped by cause. Also archived as build artifacts
  (`projects/<project>/target/<stage>/serenity-report`).
- **JUnit** results – test trend and failures on the build page.
- **Playwright report** with traces – build artifacts. **Not redacted**: traces contain passwords, tokens and
  cookies in clear text ([Reports](./reports#sensitive-data)), so restrict who can read the job's artifacts.

### How the history survives every build

The history of all projects and stages travels from build to build in one artifact, `serenity-history.tar.gz`:

1. **Restore report history** (first stages): the pipeline looks for the newest of the last 20 builds of the job that
   has `serenity-history.tar.gz` (_Copy Artifact_ plugin) and unpacks it. A branch or pull request without history of
   its own starts from the history of `main` – its report shows the trend of `main` plus its own runs, `main` stays
   untouched.
2. **End-to-end**: `voight run --env int,abn` runs each stage on its own and adds one run to the history of each
   project and stage that ran. The history keeps the last 30 runs (`report.maxHistory`).
3. **post › always**: the pipeline packs the history of _every_ project and stage in the workspace – also those not
   run in this build – and archives it again. So a quick build with `PROJECTS=protrader`, `RUN_E2E=false` or an
   aborted build never loses the history of the others.

The run number in the history is the Jenkins build number. History lives as long as builds keep their artifacts
(`artifactNumToKeepStr: '10'` – the newest build with history is always among them).

Build parameters (`PROJECTS`, `TEST_ENV`, `BROWSERS`, `TAGS`) are validated against allowlists in the first stage and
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
