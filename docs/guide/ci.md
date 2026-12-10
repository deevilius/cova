# Continuous integration

The repository contains GitHub Actions workflows in `.github/workflows/`:

| Workflow      | Does                                                                                     |
| ------------- | ---------------------------------------------------------------------------------------- |
| `tests.yml`   | lint, build, typecheck, unit tests, docs build, changeset check on PRs, end-to-end tests |
| `release.yml` | version PR, tags and GitHub Releases, see [Releasing](../contributing/releasing)         |
| `docs.yml`    | builds this documentation and deploys it to GitHub Pages                                 |

## End-to-end tests in CI

```yaml
env:
  CI: true
  STAGING_ADMIN_PASSWORD: ${{ secrets.STAGING_ADMIN_PASSWORD }}
steps:
  - run: npx tyrell doctor --env staging # fails fast if a secret is missing
    working-directory: projects/example
  - run: npx tyrell run --env staging -- --shard=1/2
    working-directory: projects/example
```

With `CI` set, Tyrell switches to the `dot` and `github` reporters, writes blob reports for merging shards,
forbids `test.only`, uses 4 workers and retries failed tests twice (unless the environment says otherwise).

## Secrets

Store every variable referenced with `secret()` as a CI secret and pass it to the job as an environment variable.
`tyrell doctor --env <name>` prints the full list.

## Report history

To keep trends across runs, restore and save `target/serenity-report` with `actions/cache` – see `tests.yml`.

## Oracle in CI

`tests.yml` starts Oracle Database Free as a service container and seeds it with
`projects/example/db/schema/orders.sql` for the `local` environment.
