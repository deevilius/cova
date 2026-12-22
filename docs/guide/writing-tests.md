# Writing tests

COVA tests use the [Screenplay Pattern](https://serenity-js.org/handbook/design/screenplay-pattern/):
**actors** with **abilities** perform **tasks** made of **interactions** and answer **questions** (see the
[glossary](./glossary)).

```ts
// projects/demo/spec/web/shop/cart/cart.spec.ts
import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it } from '@comdirect-qa/cova-core';

import { CartPage } from '../../../../src/screenplay/shop/cart';
import { AddToCart, InventoryPage, OpenCart } from '../../../../src/screenplay/shop/inventory';
import { LogInAs } from '../../../../src/screenplay/shop/login';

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

Import `describe`, `it` (or `test`), `beforeEach` etc. from `@comdirect-qa/cova-core` – not from `@playwright/test` – so the
COVA fixtures are available.

## Fixtures

| Fixture                  | Description                                                  |
| ------------------------ | ------------------------------------------------------------ |
| `actor`                  | the default actor (`Serena`)                                 |
| `actorCalled(name)`      | further actors, e.g. an admin and a customer in one scenario |
| `env`                    | the environment under test, secrets resolved lazily          |
| `page`, `browserName`, … | all Playwright fixtures                                      |

## Abilities every actor has

| Ability                      | Purpose                                                           |
| ---------------------------- | ----------------------------------------------------------------- |
| `BrowseTheWebWithPlaywright` | web UI, see [Web](./web)                                          |
| `CallAnApi`                  | HTTP calls to the `apiUrl` of the environment, see [API](./api)   |
| `UseEnvironment`             | URLs, credentials, feature flags and variables of the environment |
| `QueryOracleDatabase`        | SQL, see [Oracle database](./database)                            |
| `ManageCleanup`              | clean-up after the test, see [Test data](./test-data)             |
| `TakeNotes`                  | remember values between steps (`notes()`)                         |

## Environment questions

```ts
import { Environment } from '@comdirect-qa/cova-core';

Environment.url('/login'); // absolute URL relative to baseUrl
Environment.apiUrl('/orders'); // absolute URL relative to apiUrl
Environment.username('admin');
Environment.password('admin'); // never printed in reports
Environment.feature('newCheckout'); // boolean
Environment.variable('defaultCurrency');
```

Paths are always relative to the base URL – `/login` on `https://example.com/app/` becomes
`https://example.com/app/login`.

## Tags

Tag tests to select them and to exclude them per environment:

| Tag            | Meaning                                                  |
| -------------- | -------------------------------------------------------- |
| `@smoke`       | fast, essential checks – run on every deployment         |
| `@regression`  | full functional coverage                                 |
| `@destructive` | changes or deletes data – usually excluded in production |
| `@a11y`        | accessibility checks                                     |

```sh
npx cova run --tag @smoke
npx cova run --exclude-tag @destructive
npx cova run --domain trading
```

## Project structure

Keep application-specific code in `src/screenplay/`, grouped by [domain and business capability](./domains.md):

```
src/screenplay/
  shop/login/ LoginPage.ts (page elements, questions), tasks.ts
  shop/cart/  CartPage.ts, tasks.ts
```

The demo project in `projects/demo` shows all of this with real, passing tests.
