# Reports

Every run produces three reports – **one set per stage** in `target/<stage>/`, so reports and history of `feat` and
`test` never mix:

| Report                  | Location                           | Open with                                      |
| ----------------------- | ---------------------------------- | ---------------------------------------------- |
| Serenity/JS HTML report | `target/<stage>/serenity-report`   | `npx cova report [--stage <stage>]`            |
| Playwright HTML report  | `target/<stage>/playwright-report` | `npx cova report --stage <stage> --playwright` |
| JUnit XML               | `target/<stage>/junit/results.xml` | your CI system                                 |

`npx cova run --stage feat07,test21` runs the stages one after another, each as its own run. Without `--stage`,
`cova report` opens the most recent report (or asks, at a terminal, when there are several).

![What cova run does](./images/run-flow.svg)

## Serenity/JS HTML report

The [Serenity/JS HTML reporter](https://serenity-js.org/handbook/reporting/html-reporter/) creates a self-contained
`index.html` – no Java needed. It shows:

- every task, interaction and assertion with timing
- screenshots of failed steps, HTTP requests and responses, SQL statements, accessibility scans
- requirements derived from the `spec/` folder structure
- history and trends across runs, flaky and degraded tests, failures grouped by root cause

History is kept per stage in `target/<stage>/serenity-report/test-runs`, the last 30 runs by default. Configure how
many runs to keep:

```ts
export default defineCovaConfig({
  environments,
  report: { title: 'Shop – end-to-end tests', maxHistory: 30 },
});
```

Don't delete `target/` between runs if you want a local history. On Jenkins the history of every project and stage is
kept across builds automatically (see [CI](./ci#reports-and-history)).

## All projects and stages on one page

```sh
npx cova report --collect target/cova-reports -p all
```

copies the Serenity/JS report of every project and stage into one folder and writes `index.html`: a tile per project ×
stage with pass rate, failed and flaky tests, the last run and the length of its history. Jenkins publishes exactly
this page as **COVA Reports** on every build.

### Sensitive data

Before anything is written to the Serenity/JS report, COVA redacts (`***`):

- values of keys such as `password`, `passwort`, `pin`, `tan`, `mTan`, `token`, `access_token`, `secret`, `apiKey`,
  `sessionId` – in JSON and form bodies of HTTP requests and responses and in other JSON artifacts,
- the headers `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie` and `X-Api-Key`,
- the values of all secrets (and `plaintext(…)` passwords) of the selected environments, wherever they appear,
- credentials recognisable by their shape anywhere in text: `Bearer …`/`Basic …` values, JSON Web Tokens and
  sensitive `name=value` pairs in URLs and log lines (`?access_token=…`),
- the same in step descriptions and in error messages and stack traces of failed steps and scenarios.

Add project-specific keys:

```ts
export default defineCovaConfig({
  environments,
  report: { redactKeys: [/kontonummer/i, 'iban'] },
});
```

The same holds for `target/<stage>/results.json`, the JUnit XML and the texts of the Playwright report: messages, steps,
console output, annotations, text attachments and the content of the page (`error-context.md`).

Screenshots, traces and videos are **not** redacted – use test customers only, never real customer data.

::: warning Traces and videos show everything
A trace (`trace.zip`) holds every network request including `Authorization` headers, cookies and form fields; a video shows
what was typed. COVA therefore records neither on production and on shared stages (`ai: 'ask'` or `'blocked'` in the
environment). For one diagnosis `npx cova run --stage <stage> -- --trace on` still does: treat that trace like a password
and delete it afterwards. Traces of the other stages stay inside the team, too.

What a test prints while it runs, and passwords written into a spec, are not redacted on the terminal and in the code
view of the report.
:::

## Playwright report

The Playwright report adds traces (recorded on the first retry), videos of failed tests (neither on shared stages and
production) and the Playwright error
context, ideal for debugging a single failure.
