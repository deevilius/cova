# Test library

The test library is the reusable regression set of a project: one test case per file, ordered by **business
capability** (login, cart, checkout …), not by ticket. A case can be manual, automated or both. Cases are written and
reviewed in Git like code and published to ALM Octane, which is the official record for every case used in an
acceptance. Why: [decision 0004](../decisions/0004-test-library-in-git-octane-as-record.md).

```text
projects/saucedemo/qa/library/
  capabilities.yml               id prefix + capability → Jira components/labels, Confluence pages
  login/SAUCE-TC-0001.md         one test case
  login/SAUCE-TC-0002.md
  cart/SAUCE-TC-0003.md
  checkout/SAUCE-TC-0005.md
```

The folder of a case is its capability – the same name as `src/screenplay/<capability>`.

## A test case

```markdown
---
type: test-case
id: SAUCE-TC-0005 # stable, never reused
title: A customer can order a product
capability: checkout # = the folder
kind: automated # manual | automated | both
priority: critical # low | medium | high | critical
regression: true # part of the regression set
specs:
  - 'spec/web/checkout.spec.ts#lets a customer order a product'
status: reviewed # draft → reviewed → published → obsolete
---

# A customer can order a product

## Preconditions

- logged in as `customer`, "Sauce Labs Backpack" is in the cart

## Steps

1. Open the cart and start the checkout
2. Enter first name, last name and postal code
3. Finish the order

## Expected results

- the confirmation says "Thank you for your order!"
```

| Field        | Meaning                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------- |
| `id`         | `<PREFIX>-TC-<nnnn>`, the prefix from `capabilities.yml`; the file is called `<id>.md`                     |
| `kind`       | `manual` needs steps and expected results, `automated` needs `specs`, `both` needs both (once reviewed)    |
| `specs`      | `spec/<kind>/<file>.spec.ts#<test title>` – the file and the exact title of the `it(...)`                  |
| `octane`     | id of the test in Octane, written by "Publish to Octane" in COVA Studio – never by hand                    |
| `octaneHash` | content hash at the last publish; when the case changes afterwards, `cova qa check` warns to publish again |
| `tags`       | optional extra tags; `jira`: optional ticket keys the case came from                                       |

The body has the sections `## Preconditions`, `## Steps` (numbered), `## Expected results` and optionally
`## Gherkin` with a fenced `gherkin` block. Write steps in business language, like a spec title: what the user does,
not which button has which selector.

### Life of a case

1. **draft** – written by hand, by `cova ai` or from a Jira ticket / Confluence page in COVA Studio (optionally
   with a Gherkin scenario per case).
2. **reviewed** – the pull request is approved; an automated case links its spec.
3. **published** – the case is in Octane (`octane` and `octaneHash` are set); only now can it be part of an
   acceptance.
4. **obsolete** – the behaviour is gone. Keep the file, never reuse the id.

## Linking a test to its case

An automated test names its case with `testCase()` from `@comdirect-qa/cova-core`:

```ts
import { describe, it, testCase } from '@comdirect-qa/cova-core';

describe('Checkout', () => {
  it(
    'lets a customer order a product',
    { tag: ['@regression'], annotation: [testCase('SAUCE-TC-0005')] },
    async ({ actor }) => {
      // …
    },
  );
});
```

The id appears as an annotation in the Playwright report and in the live events of `cova run`; Jenkins uses it to
write the result to the Octane test of the case. The ESLint rule `cova/test-case-exists` (`npm run lint`) fails when
the id is not in the library or the case is obsolete.

## capabilities.yml

```yaml
prefix: SAUCE # ids SAUCE-TC-0001, SAUCE-TC-0002, …
capabilities:
  checkout:
    title: Checkout
    jira:
      components: [Checkout] # Jira components of the tickets that touch this capability
      labels: [checkout, payment]
    confluence: ['123456'] # page ids of the business requirements
```

A release scope starts from the Jira fix version: every ticket's components and labels lead to capabilities, and the
cases of those capabilities are the suggested regression set. Without `prefix` the project name is used (upper case,
at most 8 characters).

## In COVA Studio and Octane

Studio → **Regression library** (<kbd>g</kbd> <kbd>l</kbd>) lists the cases by capability with their status, Octane id,
drift and last local result; **New case** and **Edit** write the file (review it in a pull request), **Publish to
Octane** creates or updates the Octane test of a reviewed case and writes `octane`, `octaneHash` and
`status: published` back. How `manual`, `automated` and `both` map to Octane tests, and how results of automated
cases reach Octane from Jenkins: [Releases and Octane](releases.md).

## New cases and ids

Take the next free number of the project – one above the highest id in the library, even if a lower one is free.
COVA Studio does this for you. If two pull requests take the same id, `cova qa check` fails on the second one:
rename its file and `id`.

## Checking

```sh
npx cova qa index -p saucedemo   # the library table in qa/README.md
npx cova qa check -p saucedemo
```

| Problem                                                                        | Level   |
| ------------------------------------------------------------------------------ | ------- |
| missing or wrong field, unknown capability, file name ≠ id, duplicate id       | error   |
| linked spec file or test title does not exist                                  | error   |
| `testCase('<ID>')` in a spec with no such case                                 | error   |
| `status: published` without `octane`; `octane` without `octaneHash`            | warning |
| case changed since the last publish (`octaneHash` ≠ content hash)              | warning |
| linked spec does not call `testCase('<ID>')`, or a spec names an unlisted case | warning |

## For the Studio server

The parsing and validation are pure functions of `@comdirect-qa/cova-cli` (`packages/engine/src/commands/library.ts`):
`parseTestCase`, `parseCapabilities`, `renderTestCase`, `nextTestCaseId`, `testCaseHash`, `capabilitiesForTicket`
and `scanLibrary` for the files of a project.
