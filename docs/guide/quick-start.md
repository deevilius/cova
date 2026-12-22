# Quick start

From zero to the first green test in 5 minutes. Every step has a command you can copy. If something goes wrong,
`npx cova doctor` says what is missing. New to COVA? After this page, follow [Your first week](./learning-path).

::: tip Boot sequence
Install → run → report → write → secrets. Five steps, then COVA reports: _All systems nominal._
:::

![One actor – web, API and database in one scenario](./images/architecture.svg)

## 1. Install (once)

```sh
npm install
npx playwright install chromium
npm run build
```

`npm install` may end with _"… moderate severity vulnerabilities"_. They are in the tools that build this documentation
website, not in COVA or your tests – `npm audit --omit=dev` shows that the framework itself has none. Don't run
`npm audit fix --force`: it downgrades the documentation tools to old versions that no longer fit together.

You don't need to pull or build by hand: on start `cova` brings your `main` up to date (at most once an hour) and
rebuilds the framework when its sources changed – see [Branching](../contributing/branching.md).

## 2. Run the tests of a project

```sh
npx cova
```

`cova` without a command opens [COVA Studio](studio.md) in its own browser window (or double-click `start-studio.cmd`). Choose **Run tests**, then a project, a stage
and – if you like – browsers and tags. The form shows the same run as a command line, so you can repeat it next time
without the app:

```sh
npx cova run -p demo --stage demo --tag @smoke
```

After the run a result box shows passed, failed and flaky tests and what to do next.

![What cova run does](./images/run-flow.svg)

## 3. Look at the report

```sh
npx cova report -p demo
```

The Serenity/JS report shows every step with its timing and HTTP requests – and a screenshot where a step failed –,
plus the **history** of the stage: trends,
flaky tests and failures grouped by cause. Every stage has its own report and history – `feat` never mixes with
`test`. More: [Reports](./reports).

## 4. Write your first test

```sh
npx cova new spec web shop/cart/shopping-cart
```

creates `spec/web/shop/cart/shopping-cart.spec.ts` from a template. A test reads like a list of business steps – this one is
from `projects/demo`:

```ts
it('lets a customer add products to the cart', { tag: ['@smoke'] }, async ({ actor }) => {
  await actor.attemptsTo(
    LogInAs('customer'),
    AddToCart('Sauce Labs Backpack', 'Sauce Labs Bike Light'),
    Ensure.that(InventoryPage.cartBadge(), equals('2')),
  );
});
```

How to find selectors, write tasks and assertions: [Writing tests](./writing-tests). With GitHub Copilot, type
`/write-test` – see [AI assistant](./ai-assistant).

## 5. Secrets for your stage

Logins and passwords never go into the repository. Put them into `projects/<project>/.env.<stage>` (git-ignored) –
`cova doctor` lists exactly which variables are needed:

```sh
npx cova doctor -p protrader --stage test21
```

![Secrets flow](./images/secrets-flow.svg)

In Jenkins the same variables come from a credential – see [Jenkins](./ci).

## Cheat sheet

| I want to …                          | Command                                                 |
| ------------------------------------ | ------------------------------------------------------- |
| be guided through everything         | `npx cova`                                              |
| run the smoke tests on test21        | `npx cova run -p <project> --stage test21 --tag smoke`  |
| run on two stages                    | `npx cova run -p <project> --stage feat07,test21`       |
| re-run only the failed tests         | `npx cova run --stage test21 --last-failed`             |
| step through one test in the browser | `npx cova debug spec/web/shop/login/login.spec.ts:12`   |
| record selectors                     | `npx cova record --stage test21`                        |
| open the report of a stage           | `npx cova report --stage test21`                        |
| see projects, stages and tags        | `npx cova list`                                         |
| check secrets and setup              | `npx cova doctor --stage test21`                        |
| read the docs (offline)              | `npx cova docs` · `npx cova docs reports`               |
| let an AI agent fix a red test       | `npx cova ai heal spec/web/shop/login/login.spec.ts:12` |

Tab completion for commands, projects, stages and tags: [CLI › completion](../cli#completion).
