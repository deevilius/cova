# Criteria catalog for requirements

The central catalog `cova ai check <confluence-page>` checks a requirement against. Testers maintain it here through
pull requests. Every criterion has an id (it appears in the Confluence comment), a check question and hints. Keep the
catalog short: it goes to the AI in full with every check (this costs AI credits).

Status per criterion: ✅ met · ⚠️ partly met · ❌ open · – not applicable

## T – Testability & acceptance criteria

- **T1 Acceptance criteria present** – Are there explicitly named acceptance criteria?
  Hint: a section of their own, a table or Given/When/Then. ❌ if there is only running text without checkable criteria.
- **T2 Acceptance criteria checkable** – Can every criterion be rated clearly as passed / not passed?
  Good: "With a wrong PIN, 'Invalid PIN' is shown and the input is cleared." Bad: "Errors are handled properly."
- **T3 Expected results concrete** – Are messages, values, states, status changes or data named?
- **T4 Preconditions and test data derivable** – Is it clear which starting state and which data are needed
  (customer type, securities account, account, configuration)?
- **T5 Roles and permissions** – Is it described who may use the function and what others see?

## A – Ambiguity & completeness

- **A1 No vague terms** – Are there indefinite terms without a measure?
  Signal words: fast, promptly, if applicable, etc., user-friendly, intuitive, as … as possible, usually, appropriate,
  flexible, simple, should. On German pages also: schnell, zeitnah, ggf., gegebenenfalls, usw., benutzerfreundlich,
  intuitiv, möglichst, in der Regel, angemessen, flexibel, einfach, sollte. Quote every occurrence.
- **A2 Error and exception cases** – Is it described what happens on invalid input, a timeout, an unreachable
  third-party system or missing data?
- **A3 Limits and validations** – Are mandatory fields, formats, lengths, min/max values and rounding defined?
- **A4 Open points marked** – Are there TODOs, "tbd", "under clarification" or placeholders? List every one.
- **A5 Scope** – Is it clear what is not part of the scope (out of scope)?

## C – Consistency & dependencies

- **C1 Free of contradictions** – Do statements within the page contradict each other (text, table, image
  description)? Quote both places.
- **C2 Consistent terms** – Is the same thing always named the same way (e.g. not alternately securities account /
  account)?
- **C3 Interfaces and dependencies** – Are the third-party systems, interfaces, batches and other teams involved named,
  including their behaviour in case of errors?
- **C4 References resolvable** – Are referenced Jira tickets, pages and documents given and unambiguous?
