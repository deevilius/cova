# Environments

An environment describes _where_ tests run: URLs, credentials, databases, timeouts and switches.
Tests never contain `if (env === 'prod')` – everything that differs between environments is configuration.

```ts
// environments/staging.ts
import { defineEnvironment, secret } from '@comdirect-qa/cova-core';

export default defineEnvironment({
  name: 'staging',
  ai: 'ask', // what AI agents may do here – see "AI access" below
  description: 'Shared integration environment',
  baseUrl: 'https://staging.shop.example.com/',
  apiUrl: 'https://api.staging.shop.example.com/',
  credentials: {
    admin: { username: 'admin', password: secret('STAGING_ADMIN_PASSWORD') },
    customer: { username: 'jane@example.com', password: secret('STAGING_CUSTOMER_PASSWORD') },
  },
  databases: {
    main: {
      connectString: secret('STAGING_DB_CONNECT_STRING'),
      user: 'app',
      password: secret('STAGING_DB_PASSWORD'),
    },
  },
  headers: { 'X-Test-Run': 'cova' },
  timeouts: { test: 90_000, expect: 10_000, action: 15_000, navigation: 30_000 },
  retries: 1,
  excludeTags: ['@destructive'],
  features: { newCheckout: true },
  accessibility: { standard: 'wcag21aa', minImpact: 'serious' },
  vars: { defaultCurrency: 'EUR' },
});
```

All environments of a project are listed in `environments/index.ts`; the first one is the default:

```ts
import local from './local';
import prod from './prod';
import staging from './staging';

export const environments = [local, staging, prod];
```

`cova new stage <name> --base-url <url>` creates the file and registers it for you.

### Many environments of the same kind

When environments differ only by their name, one pattern replaces a file for each. `withEnvironmentPattern` returns a
list that shows a few environments and creates the others when somebody asks for them (`--stage test21`):

```ts
import { withEnvironmentPattern } from '@comdirect-qa/cova-core';

export const environments = withEnvironmentPattern([create('test00')], {
  names: ['test00', 'test01', 'test02'],
  label: 'testxx', // in messages
  create, // (name) => defineEnvironment({ name, … })
});
```

`--stage all` and the overviews use the listed ones only. The comdirect projects use `comdirectEnvironments`, which is
built on this – see [comdirect](./comdirect#test-environments).

## Production guard rails

`excludeTags` (denylist) and `onlyTags` (allowlist) restrict what runs in an environment:

```ts
export default defineEnvironment({
  name: 'prod',
  ai: 'blocked', // production is always off-limits for AI agents
  baseUrl: 'https://www.example.com/',
  production: true, // requires onlyTags, makes all databases read-only
  onlyTags: ['@prod-safe'], // only tests explicitly marked as safe for production
  excludeTags: ['@destructive'], // never tests that change data – wins over onlyTags
});
```

Both are applied as `grep`/`grepInvert` of the Playwright projects **and** checked again by an automatic fixture
before each test, so `--grep` on the command line cannot bypass them: a test that is not allowed is skipped with the
reason.

`production: true` makes the guard rails mandatory: the definition fails validation without `onlyTags`, and every
database of the environment is read-only, whatever its own `readOnly` setting. For comdirect projects,
`comdirectEnvironment({ stage: 'prod', ... })` sets all of this – see [comdirect](./comdirect).

An environment named like production – `prod`, `production`, `prd`, `live`, also with a suffix such as `prod-eu` – must
set `production: true`, otherwise it fails validation. So a second production environment can't slip in without the
guard rails.

## AI access

Every environment states what AI agents (`cova ai …`, Copilot in VS Code) may do there. The key is **required**, so
the decision is explicit and visible in review:

| `ai`      | Meant for                                | Agents may …                                                         |
| --------- | ---------------------------------------- | -------------------------------------------------------------------- |
| `auto`    | `local`, `dev`, `feat-…`, `test` stages  | read and interact (click, fill, …) without asking                    |
| `ask`     | shared stages                            | read without asking; every interaction needs a person's confirmation |
| `blocked` | production (`production: true` requires) | nothing – no agent access to the whole host                          |

A URL that belongs to no environment is treated like `ask`. `cova new stage` suggests the level from the name;
`comdirectEnvironment` sets it itself: `auto` on devxx, featxx and testxx, `ask` on the shared test00 and test19,
`blocked` on production.
`cova list --stages --json` shows the level of each environment.

## Validation

`defineEnvironment` validates the definition with a [Zod](https://zod.dev) schema when the configuration is loaded.
Unknown keys (typos), invalid URLs or names fail immediately with a readable message instead of in the middle of a run.

## Secrets

![Secrets flow](./images/secrets-flow.svg)

`secret('NAME')` references an environment variable. Secrets are resolved **lazily**: a missing database password
only fails a test that uses the database, not a web test.

Values come from, in this order:

1. variables already set in the shell or CI
2. `.env.<environment>` in the project directory, e.g. `.env.staging`
3. `.env`

`.env*` files are git-ignored; `.env.example` documents the names. `secret('NAME', { optional: true })` resolves to
`undefined` instead of failing. `cova doctor` lists every secret of every environment and whether it is set.

Passwords (`credentials.*.password`, `databases.*.password`) **must** be secrets – a plain string fails validation.
For a value that is public anyway, e.g. the documented password of a demo application, opt out explicitly and give a
reason; `cova doctor` warns about every such value, and it is redacted in the report like a secret:

```ts
credentials: {
  admin: {
    username: 'admin',
    password: plaintext('password123', { reason: 'publicly documented demo credentials' }),
  },
},
```

## Selecting environments and browsers

![Stage × browser matrix](./images/stage-matrix.svg)

```sh
npx cova run --stage staging
npx cova run --stage staging,prod --browsers chromium,firefox
npx cova run --stage all
```

Without the CLI, set `TEST_ENV` and `TEST_BROWSERS` and run `npx playwright test`.

COVA creates one Playwright project per environment and browser plus one browser-less project per environment:

| Project                                  | Runs                            |
| ---------------------------------------- | ------------------------------- |
| `staging-chromium`, `staging-firefox`, … | `spec/web/**`, `spec/hybrid/**` |
| `staging-api`                            | `spec/api/**`, `spec/db/**`     |

Available browsers: `chromium`, `firefox`, `webkit`, `mobile-chrome`, `mobile-safari`.

## Reference

| Key             | Default                  | Description                                                              |
| --------------- | ------------------------ | ------------------------------------------------------------------------ |
| `name`          | –                        | lowercase id, used in project names                                      |
| `ai`            | – (required)             | AI agent access: `auto`, `ask` or `blocked`, see [AI access](#ai-access) |
| `baseUrl`       | –                        | URL of the web application                                               |
| `apiUrl`        | `baseUrl`                | URL of the API                                                           |
| `credentials`   | `{}`                     | named roles with `username` and `password` (a `secret(…)`)               |
| `databases`     | `{}`                     | Oracle databases by alias, see [Oracle database](./database)             |
| `headers`       | `{}`                     | extra HTTP headers for browser and API client                            |
| `timeouts`      | Playwright defaults      | `test`, `expect`, `action`, `navigation` in ms                           |
| `retries`       | 0 locally, 2 in CI       | retries of failed tests                                                  |
| `excludeTags`   | `[]`                     | tests with these tags don't run in this environment                      |
| `onlyTags`      | `[]`                     | allowlist: only tests with one of these tags run, e.g. `@prod-safe`      |
| `features`      | `{}`                     | feature flags, read with `Environment.feature(name)`                     |
| `accessibility` | WCAG 2.1 AA, all impacts | defaults for [accessibility checks](./accessibility)                     |
| `vars`          | `{}`                     | any project-specific values, read with `Environment.variable(name)`      |
| `production`    | `false`                  | mandatory `onlyTags`, all databases read-only                            |
