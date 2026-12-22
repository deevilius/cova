# Practice mode

Try COVA Studio without Jira, Confluence, Octane, Jenkins and without a GitHub Copilot licence:

```sh
npx cova app --demo
```

Or choose **Start practice mode** in Studio: under **Getting started**, and wherever a connection is missing.

Studio opens as always, with a yellow **Practice data** badge in the header. The tickets, requirement pages, builds
and results are invented. Jira, Confluence, ALM Octane and Jenkins are simulated on your machine, and the agents answer
from a recording. **Nothing real is touched:** COVA works on a copy of the demo project in `target/practice/`, your own
connections and tokens are neither read nor changed, and Git sync is off. Every start begins again with fresh data.

The practice mode has a Studio and a window of its own: it can be open next to the real one. **End practice** next to the
badge, or closing its window, ends it. A practice mode started from Studio also ends when that Studio does. Starting it
while it runs opens the running one.

## What is there

| Ticket   | Shows                                                                                            |
| -------- | ------------------------------------------------------------------------------------------------ |
| SHOP-101 | a story with a business requirement (FA) and no test cases – the whole way to a test is recorded |
| SHOP-102 | a bug without FA; its case is a draft and waits for a review                                     |
| SHOP-103 | finished: its cases are in Octane and automated                                                  |
| SHOP-104 | its case changed after it was published to Octane                                                |
| SHOP-105 | two reviewed cases that are not in Octane yet, in the next release                               |
| SHOP-106 | a story whose epic has no requirement page                                                       |

- **Results** shows a last run with three failures of different kinds and an unstable test, and the nightly Jenkins job.
- The library of the practice shop has a mandatory field of its own (**Risk**) and a section of its own (**Test
  data**), as a project can define them in `cova.rules.ts` ([Rules](./rules)).
- The token of every simulated service is `practice-token`. Remove one under **Connections** to see how Studio asks
  for it.
- **Open in Jira**, **Open in Octane** and the requirement links open simple pages of the simulated services.

**Not simulated:** the agents that explore, fix and review – they need GitHub Copilot – and results that Octane gets from
Jenkins. Running tests works, but it opens the public demo shop, so it needs internet access. Assumptions about your real
Jira and Octane (names of fields, access rights) can only be checked there: `cova doctor --work`.

## Exercises

Each takes 5 to 15 minutes. Start `npx cova app --demo` again whenever you want to begin afresh.

### 1. From a requirement to a clear requirement

**Goal:** the analyst checks the requirement of SHOP-101 and its author answers the open questions.

::: details Solution

1. Open **SHOP-101** and choose **Check with the analyst**.
2. Read the draft with the three questions and choose **Allow once**.
3. Answer `post`, then allow the command. The link to the requirement page now shows the comment and the answer.
4. **End session**, **Back to SHOP-101**, and check again: no questions are left, and **Analyze** is done.
   :::

### 2. Design and review test cases

**Goal:** SHOP-101 has three reviewed cases.

::: details Solution

1. In step 2, choose _Manual steps_ or _Manual steps + Gherkin_, then **Generate test cases with AI**.
2. Read every case before you allow it – deny one and see what happens.
3. Back in the ticket, open a case with a click on its id, read it, and choose **Mark reviewed**.
   :::

### 3. Publish to Octane

**Goal:** the reviewed cases of SHOP-101 and the changed case of SHOP-104 are in Octane.

::: details Solution
Tick the cases in step 3 and choose **Publish …**. COVA writes the Octane id into the case file. For SHOP-104 the test in
Octane is updated – the badge _changed since publish_ disappears.
:::

### 4. Automate a selection

**Goal:** two cases of SHOP-101 have an automated test.

::: details Solution

1. Step 4 suggests two cases. The third stays manual: its title says _layout_, a judgement and not a check.
2. **Plan the automation**, allow the plan, end the session, then **Write the tests of …** and **Start**.
3. Allow the five files. End the session and go back to the ticket.
4. The cases now need an _automated_ test in Octane – step 3 offers them again. The manual tests stay in Octane with
   their runs.
   :::

### 5. Write a case yourself

**Goal:** a reviewed case "A customer can empty the cart" in the library.

::: details Solution
**Regression library → New case.** Set the status to _reviewed_: now **Risk** is required. After saving, the case is a file
in `qa/library/shop/cart/` of the copy.
:::

### 6. Judge a failed run

**Goal:** you know for every failure of the last run whether the product, the test or the environment is the reason.

::: details Solution
**Results**, then the failed tests: each one says what COVA thinks and why. The number in the cart is wrong (product), the
button is not found (test), the connection is refused (environment). For the first one, open the **Draft of a Jira
ticket**: it has the steps of the library case.
:::

### 7. Give an unstable test a rest

**Goal:** the footer test is out of the runs for two weeks.

::: details Solution
**Insights → Unstable tests → Quarantine …**, say why, choose _2 weeks_. The entry is in `qa/quarantine.json` of the
copy; **Run it again** ends the quarantine. More: [Insights and quarantine](./insights).
:::

Why it is built this way: [decision 0012](../decisions/0012-practice-mode.md).
