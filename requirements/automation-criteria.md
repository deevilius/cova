---
# Points per criterion and the threshold from which COVA Studio suggests a case for automation.
# Change them by pull request – the tester decides in the end.
threshold: 5
regression: 3
priority: 2
screenplay: 2
acceptance: 1
clarified: 1
# Words that keep a case manual (case-insensitive; a word start, words up to 4 letters as whole words).
outsideBrowser: [TAN, SMS, letter, by post, mail, second person, four-eyes, Brief, Zweitperson]
judgement: [layout, looks, readab, understandab, explor, visual, appearance]
---

# Automation criteria

COVA Studio suggests which cases of a ticket to automate (ticket workspace → **4 Automate**). Every case gets points;
from `threshold` points on it is suggested. An exclusion beats every score. Every suggestion names the criteria that
applied. **The tester decides** – the suggestion only preselects.

| Criterion                                                             | Points       | Source                                                                                     |
| --------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------ |
| `regression: true`                                                    | `regression` | front matter of the case                                                                   |
| priority `high` or `critical`                                         | `priority`   | front matter of the case                                                                   |
| the capability has Screenplay building blocks (`src/screenplay/<c>/`) | `screenplay` | repository                                                                                 |
| runs in every acceptance (tag `@regression` or `@smoke`)              | `acceptance` | `tags` of the case                                                                         |
| the requirement review has no open questions                          | `clarified`  | drafts in `target/requirements-review/` of the ticket and its FA pages say "No questions." |
| only confirms a bug fix (ticket type Bug, case not `regression`)      | excluded     | Jira ticket type                                                                           |
| needs something outside the browser (TAN, letter, second person …)    | excluded     | words of `outsideBrowser` in preconditions and steps                                       |
| a judgement, not a check (layout, readability, exploratory …)         | excluded     | words of `judgement` in title and steps                                                    |
| already automated                                                     | excluded     | `specs` of the case                                                                        |

The words are a start: a case the rules misjudge is the tester's call. Change weights, threshold and words in the
front matter above; a single project overrides them with `automation` in its `cova.rules.ts` (docs/guide/rules.md).
