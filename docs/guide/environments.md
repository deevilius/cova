# Environments

An environment describes _where_ tests run: URLs, credentials, databases, timeouts and switches.
Tests never contain `if (env === 'prod')` – everything that differs between environments is configuration.

```ts
// environments/staging.ts
import { defineEnvironment, secret } from '@tyrell/core';

export default defineEnvironment({
  name: 'staging',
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
  headers: { 'X-Test-Run': 'tyrell' },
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

`tyrell new env <name> --base-url <url>` creates the file and registers it for you.

## Validation

`defineEnvironment` validates the definition with a [Zod](https://zod.dev) schema when the configuration is loaded.
Unknown keys (typos), invalid URLs or names fail immediately with a readable message instead of in the middle of a run.

## Secrets

`secret('NAME')` references an environment variable. Secrets are resolved **lazily**: a missing database password
only fails a test that uses the database, not a web test.

Values come from, in this order:

1. variables already set in the shell or CI
2. `.env.<environment>` in the project directory, e.g. `.env.staging`
3. `.env`

`.env*` files are git-ignored; `.env.example` documents the names. `secret('NAME', { optional: true })` resolves to
`undefined` instead of failing. `tyrell doctor` lists every secret of every environment and whether it is set.

## Selecting environments and browsers

```sh
npx tyrell run --env staging
npx tyrell run --env staging,prod --browsers chromium,firefox
npx tyrell run --env all
```

Without the CLI, set `TEST_ENV` and `TEST_BROWSERS` and run `npx playwright test`.

Tyrell creates one Playwright project per environment and browser plus one browser-less project per environment:

| Project                                  | Runs                            |
| ---------------------------------------- | ------------------------------- |
| `staging-chromium`, `staging-firefox`, … | `spec/web/**`, `spec/hybrid/**` |
| `staging-api`                            | `spec/api/**`, `spec/db/**`     |

Available browsers: `chromium`, `firefox`, `webkit`, `mobile-chrome`, `mobile-safari`.

## Reference

| Key             | Default                  | Description                                                         |
| --------------- | ------------------------ | ------------------------------------------------------------------- |
| `name`          | –                        | lowercase id, used in project names                                 |
| `baseUrl`       | –                        | URL of the web application                                          |
| `apiUrl`        | `baseUrl`                | URL of the API                                                      |
| `credentials`   | `{}`                     | named roles with `username` and `password`                          |
| `databases`     | `{}`                     | Oracle databases by alias, see [Oracle database](./database)        |
| `headers`       | `{}`                     | extra HTTP headers for browser and API client                       |
| `timeouts`      | Playwright defaults      | `test`, `expect`, `action`, `navigation` in ms                      |
| `retries`       | 0 locally, 2 in CI       | retries of failed tests                                             |
| `excludeTags`   | `[]`                     | tests with these tags don't run in this environment                 |
| `features`      | `{}`                     | feature flags, read with `Environment.feature(name)`                |
| `accessibility` | WCAG 2.1 AA, all impacts | defaults for [accessibility checks](./accessibility)                |
| `vars`          | `{}`                     | any project-specific values, read with `Environment.variable(name)` |
