# Web

Web tests use [Serenity/JS Web](https://serenity-js.org/api/web/) on top of Playwright. Describe page elements once,
use them in tasks and questions:

```ts
import { equals } from '@serenity-js/assertions';
import { By, PageElement, PageElements, Text } from '@serenity-js/web';

export class TodoList {
  static newTodoInput = () =>
    PageElement.located(By.css('.new-todo')).describedAs('the "What needs to be done?" input');
  static items = () => PageElements.located(By.css('.todo-list li')).describedAs('todo items');
  static itemTitles = () => Text.ofAll(TodoList.items());
  static itemCalled = (title: string) => TodoList.items().where(Text, equals(title)).first();
}
```

## Building blocks

| Building block                                            | Description                               |
| --------------------------------------------------------- | ----------------------------------------- |
| `NavigateTo.homePage()`                                   | opens the `baseUrl` of the environment    |
| `NavigateTo.path('/orders')`                              | opens a path relative to `baseUrl`        |
| `LogIn.as('admin').using({ username, password, submit })` | form login with the credentials of a role |
| `DismissIfPresent.the(cookieBanner)`                      | clicks an element only if it is visible   |

```ts
await actor.attemptsTo(
  NavigateTo.path('/login'),
  DismissIfPresent.the(CookieBanner.acceptButton()),
  LogIn.as('admin').using({
    username: LoginPage.username(),
    password: LoginPage.password(),
    submit: LoginPage.submit(),
  }),
);
```

To wait for the page, wait for what the user sees: `Wait.until(CartPage.checkoutButton(), isVisible())`.
`WaitForNetworkIdle.now()` is deprecated – Playwright discourages waiting for an idle network, because pages with
polling or analytics never become idle and an idle network does not mean the page is ready.

## Browsers

Web and hybrid specs run once per configured browser. Configure the defaults in `playwright.config.ts`
(`browsers: ['chromium', 'firefox']`) and override them per run with `--browsers`.

## Evidence

Screenshots of failures (Serenity/JS Photographer), Playwright traces on the first retry and videos of failed tests
are collected automatically and linked from the [reports](./reports).
