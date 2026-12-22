# 0010 – Numbered test environments from a pattern

- Status: accepted
- Date: 2026-12-22
- Deciders: COVA QA

## Context and problem

The projects knew `dev`, `feat`, `test` and `prod`. In reality every team has its own `devxx` and `testxx`, every
developer a `featxx`, and all share `test00` (the coming release) and `test19` (the release in production). That is up to
300 environments per project which differ only by their name. Their addresses are internal host names and must not be in
the repository. COVA is not meant to run against production.

## Options

1. **A file per environment** – explicit, but hundreds of files in three projects that all say the same.
2. **One environment with the number in a variable** – few files, but reports, history and credentials of different
   environments would share one name.
3. **A pattern that creates an environment when it is asked for by name.**

## Decision

Option 3. `environments/index.ts` still exports a list, now of the environments worth showing (`test00`, `test19`); the
list also knows a pattern for all others (`withEnvironmentPattern` in cova-core). Every environment has its own name in
reports and its own credentials. Addresses come from one pattern per system, kept in the settings of the user or in Jenkins,
with single exceptions. AI agents ask before every interaction on `test00` and `test19`, since all teams share them.
The projects have no `prod` environment; the production guard rails stay in the code.

## Consequences

- Good: a new environment needs credentials only, no change in the repository.
- Good: website and Protrader always use the API of the same number.
- Bad: a wrong number such as `test77` is noticed only when its credentials or the server are missing.
- Good: Studio stays short – it offers the shared environments and those of the own team and developer number, which
  everybody enters once; any other one is typed in.
