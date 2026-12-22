# 0011 – Tags for the coming and the outgoing release

- Status: accepted
- Date: 2026-12-22
- Deciders: COVA QA

## Context and problem

`test19` has the release in production, `test00` and the team environments the coming one. Tests for the coming release
fail on `test19`, and tests of behaviour it changes fail everywhere else. Both states have to be tested at the same time.

## Options

1. **A branch of the tests per release** – exact, but every fix has to be made twice, and branches drift apart.
2. **Conditions in the tests** – one test for both states, but logic in specs that nobody removes later.
3. **Two tags on `main`** – `@next` and `@outgoing`, with the environments deciding what runs.

## Decision

Option 3. `test19` excludes `@next`, all other environments exclude `@outgoing`; `comdirectEnvironment` sets this for
every project. After a release `cova release finish` removes `@next` and lists the `@outgoing` tests. A person deletes
those, and the result is reviewed as a pull request.

## Consequences

- Good: new tests are merged at once, and `test19` stays green.
- Bad: somebody has to run the command after every release; until then new tests do not run on `test19`.
- Bad: only one coming release can be in work. Two at a time would need a release number in the tag.
