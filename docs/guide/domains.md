# Domains and use cases

Tests, test cases and Screenplay building blocks are ordered by what the bank does: first the **domain** (Banking,
Trading, …), then the **use case** (transfers, orders, …). In files and in COVA Studio a use case is called
**capability**. The website, the API and ProTrader offer much of the same business with a different front end, so they
share one catalog. Why: [decision 0009](../decisions/0009-domains.md).

## The catalog

`requirements/domains.yml` defines the domains
and use cases of all comdirect projects:

```yaml
domains:
  banking:
    title: Banking
    capabilities:
      transfers: # the folder name, unique across all domains
        title: Überweisungen
        scope: SEPA, Echtzeit, Termin, Dauerauftrag # what belongs to it
        jira:
          components: [Transfers] # Jira components of the tickets that touch it
          labels: [transfer]
        confluence: ['123456'] # page ids of the business requirements
```

`title`, `scope`, `jira` and `confluence` are optional. Each project names its use cases in
`qa/library/capabilities.yml`:

```yaml
prefix: PRO # ids PRO-TC-0001, PRO-TC-0002, …
catalog: requirements/domains.yml
capabilities: [portfolio, orders, quotes] # without this line: all of the catalog
```

A project with a business of its own, like the demo project, writes `domains:` into its `capabilities.yml` instead of
`catalog:` – in the same format.

## Folders

| What                                   | Folder                                   |
| -------------------------------------- | ---------------------------------------- |
| tests                                  | `spec/<kind>/<domain>/<capability>/`     |
| page elements, tasks and questions     | `src/screenplay/<domain>/<capability>/`  |
| test cases                             | `qa/library/<domain>/<capability>/`      |
| tests of no domain, e.g. the home page | `spec/<kind>/`                           |
| building blocks of all domains         | `src/screenplay/<name>/`, e.g. the login |

The folder decides the domain – there is no tag to forget. `cova qa check` fails for a folder that is not in the
catalog. `npx cova new spec web banking/transfers/standing-order -p comdirect-web` creates a test in the right place.

## Run one domain

```sh
npx cova run -p protrader,comdirect-web -s test21 --domain trading
npx cova run -p comdirect-web --domain banking,investing -t @smoke
```

In Studio, choose the domains under **Run tests**.

Projects without tests of the domain are skipped, an unknown domain is an error. In Jenkins it is the build parameter
`DOMAINS`.

## Add or rename a use case

1. Change `requirements/domains.yml` in a pull request.
2. Add the name to `qa/library/capabilities.yml` of the projects that have it (not needed for a project with all).
3. After a rename: rename the folders and `capability:` in the cases, then run `npx cova qa index` and
   `npx cova qa check -p all`.
