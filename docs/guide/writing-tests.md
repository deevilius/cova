# Writing tests

Tyrell tests use the [Screenplay Pattern](https://serenity-js.org/handbook/design/screenplay-pattern/):
**actors** with **abilities** perform **tasks** made of **interactions** and answer **questions**.

```ts
import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it } from '@comdirect-qa/tyrell-core';

import { AddTodos, StartWithAnEmptyList, TodoList } from '../../src/screenplay/todos';

describe('Todo list', () => {
  it('records new todos', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      StartWithAnEmptyList(),
      AddTodos('Write the test strategy', 'Automate the smoke tests'),
      Ensure.that(TodoList.itemTitles(), equals(['Write the test strategy', 'Automate the smoke tests'])),
    );
  });
});
```

Import `describe`, `it` (or `test`), `beforeEach` etc. from `@comdirect-qa/tyrell-core` – not from `@playwright/test` – so the
Tyrell fixtures are available.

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
import { Environment } from '@comdirect-qa/tyrell-core';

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
npx tyrell run --tag @smoke
npx tyrell run --exclude-tag @destructive
```

## Project structure

Keep application-specific code in `src/screenplay/`, grouped by business capability:

```
src/screenplay/
  bookings/   Booking.ts (data + schema), tasks.ts
  todos/      TodoList.ts (page elements, questions), tasks.ts
```

The example project in `projects/example` shows all of this with real, passing tests.
