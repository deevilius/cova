# @comdirect-qa/tyrell-core

Building blocks of Tyrell, a test automation framework based on
[Serenity/JS](https://serenity-js.org) (Screenplay Pattern) and [Playwright Test](https://playwright.dev).

- `defineEnvironment()` / `secret()` – typed, validated test environments; secrets come from environment variables
- `defineTyrellConfig()` – Playwright configuration with one project per environment × browser and Tyrell's reporters
- `test`, `describe`, `it` – Playwright Test fixtures with actors who can browse the web, call the API of the
  environment, query Oracle databases, know their environment and clean up after themselves
- Screenplay building blocks for web, API, hybrid, Oracle databases and accessibility (axe-core)

```ts
import { Ensure, equals } from '@serenity-js/assertions';
import {
  describe,
  EnsureAccessible,
  ExecuteQuery,
  it,
  NavigateTo,
  QueryResult,
} from '@comdirect-qa/tyrell-core';

describe('Orders', () => {
  it('shows and stores orders', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      NavigateTo.path('/orders'),
      EnsureAccessible.page({ minImpact: 'serious' }),
      ExecuteQuery.of('SELECT COUNT(*) AS CNT FROM orders'),
      Ensure.that(QueryResult.valueOf('CNT'), equals(3)),
    );
  });
});
```

Requires Node.js 22 or 24 and `@playwright/test` ~1.65. See the documentation in `docs/` for guides and the API reference.
