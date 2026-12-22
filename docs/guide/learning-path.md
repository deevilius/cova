# Your first week with COVA

A plan for testers who are new to COVA: one topic per day, about two hours each. Every step uses the reference
projects, which run against public demo sites, so nothing here can break a real system. Words you don't know are
explained in the [glossary](./glossary).

| Day | Topic                      | You can afterwards …                                               |
| --- | -------------------------- | ------------------------------------------------------------------ |
| 1   | Install, run, report       | run any project's tests and read the report                        |
| 2   | Read a test                | explain what a spec does and where its parts live                  |
| 3   | Your first web test        | write a new test with page elements and a task, and get it green   |
| 4   | API and hybrid tests       | test an API and prepare a UI test through cookies and storage      |
| 5   | Work with the AI assistant | plan, write and fix tests with the COVA agents – and check results |

## Day 1 – install, run, report

**Goal:** the reference tests run on your machine and you know where to look when one fails.

1. Install once, from the repository root – see [Quick start](./quick-start), step 1:

   ```sh
   npm install
   npx playwright install chromium
   npm run build
   ```

2. Open COVA Studio with `npx cova`, choose **Run tests** and run `Demoprojekt`. Then run the same from the
   command line:

   ```sh
   npx cova run -p demo
   npx cova run -p demo --tag @smoke
   ```

3. Open the report and click through one test: every step, and for API tests every request and response.
   Screenshots are only taken when a step fails – you will see one on Day 2.

   ```sh
   npx cova report -p demo
   ```

4. See what exists: `npx cova list` shows projects, stages and tags; `npx cova doctor -p demo` checks the set-up.

**You are done when** both projects are green and you can find the steps of
`lets a customer add products to the cart` and the response of an API request in the report.

Read: [Reports](./reports), [Environments](./environments) (what a stage is).

## Day 2 – read a test

**Goal:** you can read a spec and find every part it uses.

1. Open `projects/demo/spec/web/shop/cart/cart.spec.ts`. It reads like a list of business steps:

   ```ts
   it('lets a customer add products to the cart', { tag: ['@smoke'] }, async ({ actor }) => {
     await actor.attemptsTo(
       LogInAs('customer'),
       AddToCart('Sauce Labs Backpack', 'Sauce Labs Bike Light'),
       Ensure.that(InventoryPage.cartBadge(), equals('2')),
       OpenCart(),
       Ensure.that(CartPage.itemNames(), equals(['Sauce Labs Backpack', 'Sauce Labs Bike Light'])),
     );
   });
   ```

2. Follow each step to its source (in VS Code: <kbd>Ctrl</kbd>+click):
   - `LogInAs` → `src/screenplay/shop/login/tasks.ts` – a **task**, built from smaller steps
   - `InventoryPage.cartBadge()` → `src/screenplay/shop/inventory/InventoryPage.ts` – a **page element**, the only place
     with a selector
   - `'customer'` → `environments/demo.ts` – a **role**; the user name and password live in the environment, not in
     the test
3. Step through the test in a visible browser and watch each step happen:

   ```sh
   cd projects/demo
   npx cova debug spec/web/shop/cart/cart.spec.ts:9
   ```

4. Break it on purpose: change `equals('2')` to `equals('3')`, run it, read the error in the terminal and in the
   report – there you also find the screenshot of the failed step – then change it back.

**You are done when** you can explain the test to a colleague without opening any file but the spec. With GitHub
Copilot, `/explain-test` explains any file in plain words – compare its answer with yours.

Read: [Writing tests](./writing-tests), [Web](./web).

## Day 3 – your first web test

**Goal:** a new, green test in the demo project that follows the rules of the repository.

Pick one behaviour that has no test yet, for example _"a customer can remove a product from the cart"_ – that is
exercise 3 of the [exercises](./exercises), with a solution to compare at the end. Warm up with exercises 1 and 2.

1. Create the spec from the template: `npx cova new spec web shop/cart/remove-from-cart -p demo`.
2. Find the selectors on the real page – never guess them. Either explore with `cova browser` (see
   [AI assistant › Exploring the application](./ai-assistant#exploring-the-application-with-cova-browser)) or record
   with `npx cova record -s demo` in `projects/demo`.
3. Add the page element to the page file of the capability (`src/screenplay/shop/cart/CartPage.ts`) and a task to
   `tasks.ts`, both with a short comment. Reuse what exists: `LogInAs`, `AddToCart`, `OpenCart`.
4. Write the test: a title that says what the customer can do, at least one tag, and an `Ensure.that(…)` that checks
   what the customer sees.
5. Check it like the build does, from the repository root:

   ```sh
   npm run lint
   npm run typecheck
   npx cova run -p demo --no-interactive -- spec/web/shop/cart/remove-from-cart.spec.ts
   ```

**You are done when** the three commands are green and your spec contains no selector and no `page.` call. Then
delete your practice files, or keep them on a branch of your own.

Read: [Writing tests](./writing-tests), [Test data](./test-data).

## Day 4 – API and hybrid tests

**Goal:** you know when a test does not need the UI, and how to skip slow UI set-up.

1. API: read `projects/demo/spec/api/booking/bookings/bookings.spec.ts` and its tasks in
   `src/screenplay/booking/bookings/tasks.ts`. Notice the three parts every API test has: a request, a status check and a
   contract check (`matchesSchema`), plus the clean-up of everything the test created.
2. Run it and open the report – every request and response is there:

   ```sh
   npx cova run -p demo
   npx cova report -p demo
   ```

3. Hybrid: read `projects/demo/spec/hybrid/shop/cart/prefilled-cart.spec.ts`. The task `OpenCartPreparedWith` logs in and
   fills the cart through a cookie and the browser storage, so the test starts right at the cart.
4. Compare the run times of `spec/web/shop/cart/cart.spec.ts` and `spec/hybrid/shop/cart/prefilled-cart.spec.ts` in the report.

5. Practise: exercises 5 (API) and 6 (hybrid) of the [exercises](./exercises).

**You are done when** you can say for three of your own test cases whether they belong in `spec/web`, `spec/api` or
`spec/hybrid`, and why.

Read: [API](./api), [Hybrid](./hybrid).

## Day 5 – work with the AI assistant

**Goal:** you let the COVA agents do the typing and you check their work.

**Before you start:** the agents run in GitHub Copilot – in VS Code (Copilot Chat, agent mode) or in the terminal
through the GitHub Copilot SDK, which comes with `npm install`. For the terminal, install GitHub Copilot CLI once with `npm install -g @github/copilot`, sign in by running
`copilot`, and check with `npx cova doctor --setup`. No Copilot at all? Add `--print` to any `npx cova ai …` command
below: cova then only prints the prompt, ready to paste into any AI chat opened on the repository
([AI assistant › Without the Copilot SDK](./ai-assistant#from-the-terminal-cova-ai)).

1. Read [AI assistant](./ai-assistant) up to "The workflow": what the agents may and may not do.
2. Plan: give the planner a short user story for SauceDemo, e.g. _"As a customer I want to sort the products by
   price"_ – in Copilot with `/plan-tests`, in the terminal with `npx cova ai plan -p demo "…"`. Review the plan
   it writes to `qa/features/<feature>/plan.md`: are the test cases the ones you would write?
3. Write: hand the plan to `/write-test` or `npx cova ai write -p demo qa/features/<feature>/plan.md`. Check the
   result against the rules of Day 3 – selectors from the real page, no `page.` in specs, tags, green run.
4. Heal: break a test as on Day 2 and let `npx cova ai heal spec/web/shop/cart/cart.spec.ts -p demo` explain and fix it.
   It must never weaken the assertion to make it green.

**You are done when** you have reviewed one plan and one generated spec, and found at least one thing you would have
done differently.

Read: [Test artefacts](./test-artifacts), [Checking requirements](./requirements-review).

## After the week

- Your own application: [Getting started › Create a project](./getting-started#create-a-project-for-your-application)
  and, at comdirect, [comdirect](./comdirect).
- Keep the [Quick start cheat sheet](./quick-start#cheat-sheet) at hand.
