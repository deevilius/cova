---
applyTo: 'projects/**/src/screenplay/**/*.ts'
description: 'How to write COVA page elements, tasks and questions (Screenplay)'
---

# Screenplay code

One folder per business capability: `src/screenplay/<domain>/<capability>/` (`shop/cart`, `trading/orders`, …). The names
come from the project's `qa/library/capabilities.yml` or its catalog `requirements/domains.yml` (`docs/guide/domains.md`).
Building blocks all domains need, like the comdirect login, are in `src/screenplay/<name>/`.

| File                          | Content                                                              |
| ----------------------------- | -------------------------------------------------------------------- |
| `<Name>Page.ts` / `<Name>.ts` | page elements and questions of one page or component (PascalCase)    |
| `tasks.ts`                    | business actions as `Task` factories (PascalCase functions)          |
| `<Name>.ts`                   | API data types, zod schemas and `Builder`s (see `docs/guide/api.md`) |
| `index.ts`                    | barrel: `export * from './…'` for every file                         |

Reference: `projects/demo/src/screenplay/shop/` (`login/`, `inventory/`, `cart/`, `checkout/`),
`projects/protrader/src/screenplay/login/`.

## Page elements

```ts
import { By, PageElement, PageElements, Text } from '@serenity-js/web';

/** Login form of the shop. */
export const LoginPage = {
  username: () => PageElement.located(By.css('[data-test="username"]')).describedAs('username field'),
  password: () => PageElement.located(By.css('[data-test="password"]')).describedAs('password field'),
  submit: () => PageElement.located(By.role('button', { name: 'Login' })).describedAs('login button'),
  error: () => Text.of(PageElement.located(By.css('[data-test="error"]')).describedAs('error message')),
};
```

- Elements are **functions** (`() => PageElement…`), never stored instances.
- Selector order: test id attribute → `By.role(role, { name })` → id/name → `By.cssContainingText` → CSS. No XPath.
- Selectors must come from a real page snapshot (`cova browser snapshot`) or codegen – never guessed. Do not copy
  snapshot refs like `e15` into code.
- Lists: `PageElements.located(...)`, filter with `.where(Text, equals(title)).first()`; nested elements with `.of(parent)`.
- Questions the specs assert on (`Text.of`, `Text.ofAll`, `Value.of`, `isVisible()`) live next to the elements.

## Tasks

```ts
import { Task } from '@serenity-js/core';
import { Click } from '@serenity-js/web';
import { LogIn, NavigateTo } from '@comdirect-qa/cova-core';

import { LoginPage } from './LoginPage';

/** Opens the shop and logs in with the credentials of a role of the environment. */
export const LogInAs = (role: string) =>
  Task.where(
    `#actor logs in as ${role}`,
    NavigateTo.homePage(),
    LogIn.as(role).using({
      username: LoginPage.username(),
      password: LoginPage.password(),
      submit: LoginPage.submit(),
    }),
  );
```

- `Task.where('#actor <does something in business words>', ...activities)`; use `d\`…\`` for descriptions with
  answerable values.
- Compose built-ins: `Click.on`, `Enter.theValue(...).into`, `Press.the(Key.Enter).in`, `Select.option`, `Scroll.to`
  (from `@serenity-js/web`) and `Wait.until(element, isVisible())` (`Wait` from `@serenity-js/core`, `isVisible`
  from `@serenity-js/web`) – never fixed sleeps.
- A task that navigates (click on a link, submit a form) ends with `Wait.until(<element of the target page>, isVisible())`.
  Lists (`Text.ofAll`, `PageElements`) do **not** wait: read too early they are simply empty `[]`.
  Example: `OpenCart` in `projects/demo/src/screenplay/shop/inventory/tasks.ts`.
- Credentials only through `LogIn.as(role)` or `Environment.username/password(role)`. comdirect projects: customers
  are personas (`src/screenplay/personas.ts`, `definePersonas`), and login tasks use the actor's own customer –
  `LogIn.with({ username: Customer.username(), password: Customer.password() })`. Never hard-code customer numbers.
- Database steps only by the special actor `actorCalled(TestDataManager)`; a persona (customer) never uses the database.
  Refer to a persona's customer with `Customer.of('Paul').number()`.
- Cleanup of created data via `ManageCleanup.as(actor).register(...)`.
- Every exported element object, task and question gets a one-line TSDoc comment.
- Only use `page` (Playwright) inside an `Interaction.where(...)` when no Serenity/JS building block exists, and say why.
