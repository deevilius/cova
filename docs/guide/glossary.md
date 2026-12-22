# Glossary

The words you meet in COVA, in plain language. COVA builds on the
[Screenplay Pattern](https://serenity-js.org/handbook/design/screenplay-pattern/): a test is written like a script in
which an actor plays a part.

## Screenplay

| Term             | What it means                                                                                                                                                                             | Example                                                   |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| **Actor**        | The person who uses the application in a test. Every test gets one for free: `actor`. A second person (an admin next to a customer) is `actorCalled('Name')`.                             | `actor.attemptsTo(…)`                                     |
| **Ability**      | What an actor can do: browse the web, call the API, query the database, remember things, clean up. COVA gives every actor all of them.                                                    | `CallAnApi`, `ManageCleanup`                              |
| **Task**         | A business step made of smaller steps, named after what the user wants. Tasks live in `src/screenplay/<domain>/<capability>/tasks.ts`.                                                    | `LogInAs('customer')`, `AddToCart('Sauce Labs Backpack')` |
| **Interaction**  | One low-level step: a click, typing, a request. Tasks are built from interactions.                                                                                                        | `Click.on(…)`, `Send.a(GetRequest.to('ping'))`            |
| **Question**     | Something the actor can find out: a text on the page, a status code, a value from the environment.                                                                                        | `CartPage.itemNames()`, `LastResponse.status()`           |
| **Assertion**    | The check of a test: the answer to a question must match the expectation. Always `Ensure.that(question, matcher)`.                                                                        | `Ensure.that(InventoryPage.cartBadge(), equals('2'))`     |
| **Page element** | The one place that knows how to find something on a page (its selector), with a name for the report. Page elements live in `src/screenplay/<domain>/<capability>/<Name>Page.ts`.          | `LoginPage.submit()`                                      |
| **Selector**     | The technical address of an element on the page, e.g. a `data-test` attribute or a button's name. Only page elements contain selectors, and they come from the real page – never guessed. | `By.css('[data-test="login-button"]')`                    |
| **Notes**        | Values an actor remembers between steps, such as the id of a booking it just created.                                                                                                     | `notes<BookingNotes>().get('bookingId')`                  |
| **Domain**       | A business area of the bank, e.g. Banking or Trading ([domains](./domains.md)). The first folder below `spec/<kind>/`, `src/screenplay/` and `qa/library/`.                               | `trading`                                                 |
| **Capability**   | A use case of a domain, e.g. transfers. Each gets one folder with its page elements, tasks and data.                                                                                      | `src/screenplay/shop/cart/`                               |

## Test files and test types

| Term                  | What it means                                                                                                                                          |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Spec**              | A test file, `spec/<kind>/<name>.spec.ts`. It contains only business steps and checks – no selectors.                                                  |
| **Web test**          | Uses the application in a browser (`spec/web`).                                                                                                        |
| **API test**          | Calls the interface of the application directly, without a browser (`spec/api`).                                                                       |
| **Hybrid test**       | Prepares the situation fast through the API, cookies or browser storage and checks the result in the browser – or the other way round (`spec/hybrid`). |
| **Database test**     | Reads or prepares data in the Oracle database (`spec/db`).                                                                                             |
| **Contract (schema)** | The agreed shape of an API answer: which fields, which types. `matchesSchema` checks an answer against it.                                             |
| **Builder**           | Creates valid test data with random values; a test only sets what it is about.                                                                         |
| **Clean-up**          | Removing what a test created, at the end of the test – also when it fails (`ManageCleanup`).                                                           |

## Stages and environments

| Term                   | What it means                                                                                                                                               |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Project**            | All tests of one application, in `projects/<name>`.                                                                                                         |
| **Stage**              | One installation of the application to test against, e.g. `dev`, `feat`, `test`, `prod`. The first stage of a project is its default.                       |
| **Environment**        | The description of a stage in `environments/<stage>.ts`: its addresses, roles, timeouts and what AI agents may do there.                                    |
| **Base URL / API URL** | The address of the application (and of its API) on a stage. Tests only use paths like `/cart.html`; COVA adds the address.                                  |
| **Role**               | A kind of user a test logs in as, e.g. `customer` or `admin`. User name and password belong to the environment, never to the test.                          |
| **Secret**             | A password or token. It lives in a git-ignored `.env.<stage>` file or in Jenkins – never in the repository. `cova doctor` tells you which ones are missing. |
| **AI level**           | What AI agents may do on a stage: `auto` (everything), `ask` (only after you agree), `blocked` (nothing, e.g. production).                                  |

## Tags

Every test has at least one tag. Tags decide what runs where.

| Tag            | Meaning                                                                   |
| -------------- | ------------------------------------------------------------------------- |
| `@smoke`       | short, essential checks – run on every deployment                         |
| `@regression`  | the full functional coverage                                              |
| `@destructive` | the test creates, changes or deletes data – never runs in production      |
| `@a11y`        | accessibility check (BFSG, WCAG)                                          |
| `@prod-safe`   | read-only, with dedicated test customers – the only tests allowed in prod |
| `@next`        | comdirect: for the coming release – not on `test19`                       |
| `@outgoing`    | comdirect: replaced by the coming release – only on `test19`              |

## Tools and results

| Term               | What it means                                                                                                                                     |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`cova`**         | The COVA command. Without arguments it opens COVA Studio, the web app; `npx cova --help` lists everything.                                        |
| **Report**         | The Serenity/JS report of a run: every step with screenshots and requests, plus the history of the stage. `npx cova report`.                      |
| **Flaky test**     | A test that sometimes passes and sometimes fails without a change. The report marks it; the cause is usually a missing wait or shared data.       |
| **`cova browser`** | Opens the application in a browser so you (or an agent) can look at the real page and its selectors, with the limits of the stage's AI level.     |
| **Agent**          | An AI assistant with a fixed job and limited rights: planner, generator, healer, reviewer, explorer, analyst. See [AI assistant](./ai-assistant). |
| **Test plan**      | The list of test cases for a feature, in `qa/features/<feature>/plan.md`, written before the tests. See [Test artefacts](./test-artifacts).       |
