---
applyTo: 'projects/**/spec/**/*.ts'
description: 'How to write COVA specs (test files)'
---

# Specs

A spec is a readable list of business steps. Everything technical lives in `src/screenplay/`.

```ts
// projects/saucedemo/spec/web/cart.spec.ts
import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it } from '@comdirect-qa/cova-core';

import { CartPage } from '../../src/screenplay/cart';
import { AddToCart, InventoryPage, OpenCart } from '../../src/screenplay/inventory';
import { LogInAs } from '../../src/screenplay/login';

describe('Cart', () => {
  it('lets a customer add products to the cart', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      LogInAs('customer'),
      AddToCart('Sauce Labs Backpack', 'Sauce Labs Bike Light'),
      Ensure.that(InventoryPage.cartBadge(), equals('2')),
      OpenCart(),
      Ensure.that(CartPage.itemNames(), equals(['Sauce Labs Backpack', 'Sauce Labs Bike Light'])),
    );
  });
});
```

Reference specs: `projects/saucedemo/spec/web/` (`login.spec.ts`, `cart.spec.ts`, `checkout.spec.ts`,
`accessibility.spec.ts`), hybrid: `projects/saucedemo/spec/hybrid/prefilled-cart.spec.ts`; API and DB specs: the
guides `docs/guide/api.md`, `database.md`.

## Rules

- File: `spec/<web|api|hybrid|db>/<kebab-name>.spec.ts`. `web` and `hybrid` run in browsers, `api` and `db`
  without a browser. New files: `npx cova new spec <web|api|hybrid|db|a11y> <name> -p <project>`.
- Imports: test functions from `@comdirect-qa/cova-core` – in comdirect projects with personas from
  `../../src/test` –, assertions from `@serenity-js/assertions`, project building blocks from
  `../../src/screenplay/<capability>` (the barrel, not single files).
- comdirect: a test that needs a customer uses a persona, `actorCalled('Paul')`, not the default `actor`. Database
  steps: `actorCalled(TestDataManager)`.
- One `describe` per feature, titled with the feature name. `it` titles describe behaviour from the user's view.
- Tags on every `it` (`{ tag: ['@smoke'] }`, comdirect: `{ tag: [Tags.smoke] }`). Data-changing tests also get
  `@destructive`. Only read-only tests with dedicated test customers get `@prod-safe`.
- The test body is `await actor.attemptsTo(...)` with tasks and `Ensure.that(...)`. Use `actorCalled('Name')`
  for a second actor. No `page`, no selectors, no loops or `if` logic in specs.
- Assert the outcome the user cares about (texts, counts, status codes, schema) – not implementation details.
- Not finished or blocked by a known bug: `it.fixme('…', { tag: [...] }, async ({ actor }) => { … })` plus a
  comment with the reason. Never `it.only`, never `it.skip` without a reason.
- Preconditions that are not under test: set them up via API, storage or database (see `spec/hybrid`).
