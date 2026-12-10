# CLI

`@comdirect-qa/tyrell-cli` provides the `tyrell` command. In a workspace, run it with `npx tyrell`.

```
tyrell init <dir> [--name <package>] [--base-url <url>] [--api-url <url>] [--force]
tyrell new env <name> --base-url <url> [--api-url <url>] [--with-db] [--force]
tyrell new spec <web|api|hybrid|db|a11y> <name> [--force]
tyrell doctor [--env <names>] [--setup]
tyrell run [--env <names>] [--browsers <list>] [--tag <tags>] [--exclude-tag <tags>] [-- <playwright args>]
tyrell report [--playwright]
```

Global options: `--dir <path>` (project directory; default: the closest directory with a `playwright.config.ts`),
`--help`, `--version`.

## init

Creates a new test project for an application under test: `package.json`, `tsconfig.json`, `playwright.config.ts`,
the environment `local`, example web, API and accessibility specs, `.env.example` and `.gitignore`.

```sh
npx tyrell init projects/shop --base-url https://shop.example.com/ --api-url https://api.shop.example.com/
```

The package name defaults to the directory name; refuses to write into a non-empty directory without `--force`.

## new env

Creates `environments/<name>.ts`, registers it in `environments/index.ts` and adds its secrets to `.env.example`.
`--with-db` adds an Oracle database with secret connection details.

```sh
npx tyrell new env staging-eu --base-url https://staging-eu.shop.example.com/ --with-db
```

Secret names are derived from the environment name, e.g. `STAGING_EU_ADMIN_PASSWORD`.

## new spec

Creates `spec/<kind>/<name>.spec.ts` from a template. Accessibility specs (`a11y`) go to `spec/web`.

```sh
npx tyrell new spec api orders
npx tyrell new spec a11y checkout
```

## doctor

Validates all environment definitions and checks, for the selected environments, that every required secret is set
– in the shell, in CI or in `.env` files – and that no address is still a placeholder (`*.invalid`,
`placeholder`, `<...>`). Also checks the Node.js version. Exits with code 1 if a problem is found, so it can guard
CI jobs.

```sh
npx tyrell doctor --env staging
npx tyrell doctor --setup
```

`--setup` additionally checks the machine – useful on a new workstation or CI agent: npm registry (Nexus instead of
the public registry), registry of the `@comdirect-qa` scope, proxy variables, `NODE_EXTRA_CA_CERTS`, installed
Playwright browsers and the Git remote.

## run

Runs Playwright Test with environment, browser and tag selection – the same on PowerShell, bash and CI. Everything
after `--` is passed to Playwright.

```sh
npx tyrell run --env staging,prod --browsers chromium,firefox --tag @smoke
npx tyrell run --env local --exclude-tag @destructive -- --headed --workers 1
npx tyrell run -- spec/db
```

Tags may be given with or without `@` and comma-separated: `--tag smoke,a11y`.

## report

Serves the Serenity/JS HTML report on `127.0.0.1` and opens it; `--playwright` opens the Playwright report instead.
