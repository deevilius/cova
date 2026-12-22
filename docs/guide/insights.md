# Insights and quarantine

**Studio → Insights** answers three questions about the regression of a project: What does it cover? Which tests can we not
trust? What does the library need?

## Why did a test fail?

**Results** sorts every failed test by its error message:

| Verdict     | Signs                                                              | Who acts               |
| ----------- | ------------------------------------------------------------------ | ---------------------- |
| Product     | another value than expected, internal error (500)                  | development – a bug    |
| Test        | element not found, locator matches several elements, error in code | test automation        |
| Environment | no connection, 502/503/504, certificate, database, missing browser | whoever owns the stage |
| Unclear     | none of them                                                       | you: read the trace    |

It is a suggestion made by fixed rules, not by an AI: an element that is not found can be a real bug, too. **Draft of a
Jira ticket** has the steps and the expected result of the library case, the actual result and the stage. Passwords,
tokens and bank data are replaced. COVA creates nothing in Jira – copy the text and check it.

## At a glance

- **Automated**: share of the reviewed and published cases whose kind is `automated` or `both`. Drafts and obsolete cases
  do not count.
- **Capabilities with a case**: capabilities of the [domains](./domains) with at least one reviewed case.
- **Unstable tests**: share of the tests that ran on this computer.

## Unstable tests

COVA remembers how every test ended in its last 30 runs on this computer (`target/.cova/tests.json`, not in Git). A test is
unstable when it passed only on a retry, or went back and forth between passed and failed. A test that fails since
yesterday is not unstable but broken, and a run in which the stage was down does not count.

What ran on Jenkins is not part of it, unless Jenkins keeps its workspace and you look there.

## Quarantine

An unstable test costs trust: nobody looks at red results any more. **Quarantine …** takes it out of the runs until a date,
at most 30 days ahead. The entry goes to `qa/quarantine.json` of the project and is reviewed like every change:

```json
[
  {
    "test": "spec/web/shop/cart/cart.spec.ts#lets a customer add products to the cart",
    "reason": "The badge is updated late, SHOP-123 waits for it",
    "until": "2026-06-30",
    "jira": "SHOP-123"
  }
]
```

- Until that day `cova run` leaves the test out, locally and on Jenkins, and says how many are missing. After it the test
  runs again – nobody has to remember.
- `cova run --quarantined` runs only these tests, to see whether the repair helped.
- `cova qa check` reports entries that ended, are too long or name a test that does not exist.

A quarantine is time to repair, not a solution. A test that finds a real bug does not belong there.

## What the library needs

| List                                 | Meaning                                                  |
| ------------------------------------ | -------------------------------------------------------- |
| Possible duplicates                  | two cases of a domain share at least 60 % of their words |
| Not changed for more than a year     | by the Git history of the file – read them again         |
| Automated, but without a result      | the test has not run on this computer                    |
| Capabilities without a reviewed case | nobody tests them yet                                    |

Why it is built this way: [decision 0013](../decisions/0013-test-history-and-quarantine.md).
