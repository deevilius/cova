# 0009 – One catalog of domains and use cases, and folders that follow it

- Status: accepted
- Date: 2026-12-22
- Deciders: COVA QA
- Amends: [0004](./0004-test-library-in-git-octane-as-record.md) (the library is ordered by domain, then capability)

## Context and problem

The website, the API and ProTrader cover much of the same business with different front ends. Teams think in domains
(Banking, Trading, Investing, …) and want to run and review the tests of one domain. Until now each project had a flat
list of capabilities of its own, so the same business could have three names. The comdirect projects have no library
cases yet, so a change of the layout is cheap now.

## Options

1. **A tag per domain** (`@banking`) on every test – no moved files, but a tag can be forgotten or wrong.
2. **One project per domain** – a clear owner, but every app would be split over six projects.
3. **A shared catalog, and folders `<domain>/<capability>`** for tests, Screenplay code and test cases.

## Decision

Option 3. `requirements/domains.yml` defines the domains and capabilities (use cases) once, with their Jira and
Confluence mapping; each project selects its capabilities. A capability name is unique across all domains, so a test
case still names only its `capability`. A project with a business of its own (the demo project) defines its own domains.

What is shared is the business: names, and later test customers and data. Test cases, pages and tests stay per app.

## Consequences

- Good: `cova run --domain trading` needs no tags; `cova qa check` finds a folder outside the catalog.
- Good: the same use case has the same name in every app, so coverage can be compared.
- Bad: paths are two folders deeper.
- Follow-up: Jira components, labels and Confluence pages are entered on the work PC. Some domains have an Octane
  workspace of their own; the catalog can hold it later.
