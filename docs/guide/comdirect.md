# comdirect

`@comdirect-qa/tyrell-comdirect` holds the conventions shared by the comdirect test projects:

| Project                  | Tests             | Browsers                  |
| ------------------------ | ----------------- | ------------------------- |
| `projects/comdirect-web` | comdirect website | Chromium, Firefox, WebKit |
| `projects/comdirect-api` | comdirect API     | – (API only)              |
| `projects/protrader`     | Protrader web app | Chromium                  |

::: warning Skeleton
The projects contain **placeholder addresses** (`https://<project>.<stage>.placeholder.invalid/`) and placeholder
selectors marked with `TODO(work PC)`. `tyrell doctor` fails until the placeholders are replaced.
:::

## Stages

```ts
// projects/protrader/environments/int.ts
import { comdirectEnvironment, testCustomers } from '@comdirect-qa/tyrell-comdirect';

export default comdirectEnvironment({
  stage: 'int',
  baseUrl: 'https://protrader.int.placeholder.invalid/',
  credentials: testCustomers('int', ['depotkunde']),
});
```

`comdirectEnvironment` adds the defaults of the stage (`dev`, `int`, `abn`, `prod`): timeouts, accessibility checks
against WCAG 2.1 AA, and for **`prod`** guard rails that can be extended but not switched off:

- only tests tagged `@prod-safe` run, tests tagged `@destructive` never,
- all databases are read-only.

## Tags

| Tag            | Meaning                                                                        |
| -------------- | ------------------------------------------------------------------------------ |
| `@smoke`       | fast availability check, after every deployment                                |
| `@regression`  | full functional regression                                                     |
| `@prod-safe`   | read-only, no side effects, test customers only – the only tests run in `prod` |
| `@destructive` | places orders, transfers money or changes master data – never in `prod`        |
| `@a11y`        | accessibility (BFSG / WCAG 2.1 AA)                                             |

```ts
import { Tags } from '@comdirect-qa/tyrell-comdirect';

it('shows the depot overview', { tag: [Tags.smoke, Tags.prodSafe] }, async ({ actor }) => { ... });
```

## Test customers

Only **test customers** are used, never real customer accounts. Roles: `kunde`, `depotkunde`, `admin`.
`testCustomers(stage, roles)` references their credentials as secrets named `<STAGE>_<ROLE>_<USERNAME|PASSWORD>`,
e.g. `INT_DEPOTKUNDE_PASSWORD`. Locally they come from `.env.<stage>` (git-ignored), in Jenkins from the credential
`tyrell-<stage>-env` – see [CI](./ci#secrets).

```ts
LogIn.as('depotkunde').using({
  username: LoginPage.username(),
  password: LoginPage.password(),
  submit: LoginPage.submit(),
});
```

## Banking test data

Synthetic identifiers with valid check digits, for forms and API payloads:

```ts
import { germanIban, isin, wkn, isValidIban } from '@comdirect-qa/tyrell-comdirect';

germanIban(); // 'DE..' – 22 characters, valid check digits
isin(); // 'DE000…' with valid check digit
wkn(); // 6 characters without I and O
```

## Shared Screenplay tasks

- `AcceptCookieConsent.ifShown()` – clicks the consent button if the banner is shown. Set the real selector in
  `CookieConsent.selector` once known.
