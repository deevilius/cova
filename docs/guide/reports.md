# Reports

Every run produces three reports in `target/`:

| Report                  | Location                   | Open with                        |
| ----------------------- | -------------------------- | -------------------------------- |
| Serenity/JS HTML report | `target/serenity-report`   | `npx tyrell report`              |
| Playwright HTML report  | `target/playwright-report` | `npx tyrell report --playwright` |
| JUnit XML               | `target/junit/results.xml` | your CI system                   |

## Serenity/JS HTML report

The [Serenity/JS HTML reporter](https://serenity-js.org/handbook/reporting/html-reporter/) creates a self-contained
`index.html` – no Java needed. It shows:

- every task, interaction and assertion with timing
- screenshots, HTTP requests and responses, SQL statements, accessibility scans
- requirements derived from the `spec/` folder structure
- history and trends across runs, flaky and degraded tests, failures grouped by root cause

History is kept in `target/serenity-report/test-runs`. Configure how many runs to keep:

```ts
export default defineTyrellConfig({
  environments,
  report: { title: 'Shop – end-to-end tests', maxHistory: 30 },
});
```

Don't delete `target/serenity-report` between runs; in CI, keep it across builds (see [CI](./ci)).

### Sensitive data

Before anything is written to the Serenity/JS report, Tyrell redacts (`***`):

- values of keys such as `password`, `passwort`, `pin`, `tan`, `mTan`, `token`, `access_token`, `secret`, `apiKey`,
  `sessionId` – in JSON and form bodies of HTTP requests and responses and in other JSON artifacts,
- the headers `Authorization`, `Proxy-Authorization`, `Cookie`, `Set-Cookie` and `X-Api-Key`,
- the values of all secrets of the selected environments, wherever they appear.

Add project-specific keys:

```ts
export default defineTyrellConfig({
  environments,
  report: { redactKeys: [/kontonummer/i, 'iban'] },
});
```

Screenshots, traces and videos are **not** redacted – use test customers only, never real customer data.

## Playwright report

The Playwright report adds traces (recorded on the first retry), videos of failed tests and the Playwright error
context, ideal for debugging a single failure.
