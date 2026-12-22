# COVA – rules for AI assistants

COVA is a test automation framework: **Serenity/JS Screenplay on top of Playwright Test**, in an npm-workspace
monorepo. Most people asking you for help are **testers, not developers**. Explain briefly, write simple code,
follow the rules below exactly, and reuse what exists instead of inventing new abstractions.

Answer in the chat in the language the user writes in. Everything you write into the repository is English: code,
identifiers, test titles, comments, documentation, QA artefacts and generated texts such as review comments.

## Repository map

| Path                                             | What it is                                                                                                                                                                    |
| ------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/core`                                  | `@comdirect-qa/cova-core` – fixtures, config, environments, Screenplay blocks                                                                                                 |
| `packages/comdirect`                             | `@comdirect-qa/cova-comdirect` – `Tags`, roles, stages, comdirect helpers                                                                                                     |
| `packages/confluence`                            | `@comdirect-qa/cova-confluence` – Confluence client (pages, comments, Markdown)                                                                                               |
| `packages/integrations`                          | `@comdirect-qa/cova-integrations` – Jira, Octane, Jenkins clients, credential store                                                                                           |
| `packages/engine`                                | `@comdirect-qa/cova-engine` – the command layer behind `cova` and COVA Studio                                                                                                 |
| `packages/server`                                | `@comdirect-qa/cova-server` – the local server of COVA Studio (`cova app`)                                                                                                    |
| `packages/cli`                                   | `cova` CLI – the terminal front end                                                                                                                                           |
| `packages/studio`                                | COVA Studio – the local web app served by `cova app` (React + Vite)                                                                                                           |
| `projects/<name>`                                | one test project per application                                                                                                                                              |
| `projects/<name>/environments/`                  | `defineEnvironment(...)` per environment, `index.ts` lists them (first = default)                                                                                             |
| `projects/<name>/spec/<kind>/<domain>/<cap>/`    | specs; the folder (`web`, `api`, `hybrid`, `db`) decides how they run                                                                                                         |
| `projects/<name>/src/screenplay/<domain>/<cap>/` | page elements, tasks, questions and data of one business capability                                                                                                           |
| `projects/<name>/qa/`                            | test artefacts: `features/<f>/plan.md`, `sessions/<date>-<area>/report.md`, `pages/`, `library/<domain>/<capability>/<ID>.md` (regression cases, linked with `testCase(...)`) |
| `projects/demo`                                  | **the reference** (Demoprojekt) – real, passing web, accessibility and API tests of two public demo applications (SauceDemo, restful-booker)                                  |
| `requirements/catalog.md`                        | criteria catalog for `cova ai check` (Confluence requirement review)                                                                                                          |
| `cova.rules.ts`, `projects/<name>/cova.rules.ts` | rules for test cases, Gherkin, plans and specs (`docs/guide/rules.md`); only a person changes them, `npx cova qa rules -p <name>` lists them                                  |
| `docs/guide/`                                    | user guide (`writing-tests.md`, `web.md`, `api.md`, `environments.md`, …)                                                                                                     |
| `docs/decisions/`, `docs/specs/`                 | design decisions (ADRs) and feature specs of the framework itself                                                                                                             |

## MUST

1. **Imports**: `describe`, `it`, `test`, `beforeEach`, … come from `@comdirect-qa/cova-core`, never from
   `@playwright/test`. Assertions are `Ensure.that(...)` with matchers from `@serenity-js/assertions`.
2. **Test shape**: `it('<behaviour in plain English>', { tag: [...] }, async ({ actor }) => { await actor.attemptsTo(...) })`.
   Every test has at least one tag: `@smoke`, `@regression`, `@destructive`, `@a11y`, `@prod-safe`
   (comdirect projects use `Tags.*` from `@comdirect-qa/cova-comdirect`). Tags go on `it`, not on `describe`.
3. **Spec location**: `projects/<p>/spec/<web|api|hybrid|db>/<kebab-name>.spec.ts`. Accessibility specs live in `web/`.
4. **UI access only through Screenplay**: page elements are `PageElement`/`PageElements` factories in
   `src/screenplay/<domain>/<capability>/<Name>.ts`, actions are `Task.where('#actor …', …)` factories in `tasks.ts`, exported
   through `index.ts`. Specs read like a list of business steps – no selectors, no `page.` calls in specs.
5. **Selectors**, in this order: test id `By.css('[data-testid="…"]')` (or the app's own test attribute, e.g.
   `data-test`) → `By.role('button', { name: '…' })` → `By.id` / `name` attribute → visible text
   (`By.cssContainingText`) → other CSS. **Never XPath.** Every element has `.describedAs('…')` in plain words.
6. **Selectors come from the real page.** Before you create or change a page element, explore the page with
   `cova browser` (see `.github/skills/playwright-cli/SKILL.md`), use a kept snapshot in `qa/pages/<stage>/` that is
   younger than 30 days, or a snapshot / codegen output the user gave you. Never guess selectors. If you cannot
   explore, stop and ask.
7. **Reuse building blocks first**: `NavigateTo.homePage()` / `.path()`, `LogIn.as(role).using({...})`,
   `DismissIfPresent`, `Wait.until(element, isVisible())`, `Environment.url/username/password/feature/variable`,
   `Authenticate`, `matchesSchema`, `ExecuteQuery`, `ExecuteStatement`, `InTransaction`, `EnsureAccessible`,
   `Accessibility`, `testData`, `Builder`, `uniqueId`, `ManageCleanup`, `SetLocalStorageItem`.
   Look in `projects/demo` and existing `src/screenplay/` folders before writing something new.
8. **Secrets**: credentials only via `secret('UPPER_SNAKE')` in the environment and a git-ignored `.env.<env>`.
   A literal password is only allowed for public demo apps, as `plaintext(value, { reason: '…' })`.
   Tests read credentials with `Environment.username(role)` / `Environment.password(role)`.
9. **Data**: generate test data with `testData` / `Builder` / `uniqueId`; clean up what you create
   (`ManageCleanup`, `InTransaction`). Tests that change data are tagged `@destructive`.
10. **Verify before you say “done”** (run in the terminal, from the repo root):
    - `npm run lint`
    - `npm run typecheck`
    - `npx cova run -p <project> --no-interactive -- <path/to/file.spec.ts>`
      Report the actual result. A red test is not done.
    - changed something in `qa/`: `npx cova qa index -p <project>` and `npx cova qa check -p <project>`
    - Git hooks (Husky) run ESLint/Prettier on commit and build, typecheck and unit tests on push. Never bypass
      them with `--no-verify` or `HUSKY=0`; fix the reported problem instead.

## SHOULD

- Keep tests independent: each test starts from a known state (`NavigateTo…`, API set-up) and needs no other test.
- Prefer API or storage set-up for preconditions (`spec/hybrid`), the UI only for what is being tested.
- One behaviour per test; the title says what the user can do, not how (`lets a customer add items to the cart`).
- Add a short TSDoc comment to every exported element, task and question.
- Small steps: one capability or one spec at a time, then verify.
- Style: Prettier (single quotes, width 110, trailing commas); run `npm run format` if unsure.

## WON'T

- Never import from `@playwright/test` in projects, never use `page.waitForTimeout`, `networkidle` waits (`WaitForNetworkIdle`, deprecated), `test.only`/`it.only`, XPath.
- Never weaken an assertion, raise a timeout or add a retry just to make a red test green. If the application is
  wrong, keep the assertion and mark the test `it.fixme(...)` with a comment explaining the suspected bug.
- Never invent URLs, users, test data or selectors. Base URLs come from the environment
  (`npx cova list --stages -p <project> --json`).
- Never type passwords or other secrets from `.env` files into `cova browser` or the chat. For pages behind a
  login, ask the user to log in themselves in the opened browser (public demo logins are fine).
- Never commit real customer data, internal hostnames or credentials. Never commit or push unless asked
  (COVA Studio may sync a tester's `projects/` to a `ticket/<KEY>` or `tester/<name>` branch – that is the app, not you).
- Never change `packages/*` (the framework) – unless you are the `cova-framework` agent. When a request needs a
  framework change, do not make it: explain why a project-level change is not enough and tell the user to switch to
  the **cova-framework** agent in the agent drop-down. Framework changes need unit tests and a conventional commit
  message (`feat(core): …`, `fix(cli): …`), see `docs/contributing/releasing.md`.
- Never use Playwright MCP or any other MCP browser, and never `npx playwright-cli` directly – use `npx cova browser`,
  which enforces the `ai` level of each environment. Exit code 3: ask the user, then repeat with `--confirmed`;
  exit code 4: not allowed – do not work around it.

## Way of working

For anything bigger than a one-line fix:

1. **Explore**: read the relevant `spec/`, `src/screenplay/` and environment files; explore the page with
   `cova browser` if UI is involved.
2. **Propose** before writing code: the files you will create or change, the tests (title + tags), the elements
   and tasks, plus `Confidence: <1-10>` and `Open questions`. Below 5: stop and ask.
3. **Implement** in small steps, following the path-specific rules in `.github/instructions/`.
4. **Verify** (MUST 10) and report what passed, what failed and what you did not check.

Specialised workflows are agent skills in `.github/skills/` (`/plan-tests`, `/write-test`, `/fix-test`,
`/review-tests`, `/review-requirements`, `/explore-app`, `/new-environment`, `/explain-test`, `cova browser`). Load the matching skill when a request fits
it, even if the user did not type the slash command. Custom agents with restricted tools are in `.github/agents/`;
`cova-framework` is the only one that changes `packages/*`.
The security concept behind these limits (threats T1–T6, controls C1–C8) is `docs/security/ai-harness.md`.
