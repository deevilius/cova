# comdirect

`@comdirect-qa/cova-comdirect` holds the conventions shared by the comdirect test projects:

| Project                  | Tests             | Browsers                  |
| ------------------------ | ----------------- | ------------------------- |
| `projects/comdirect-web` | comdirect website | Chromium, Firefox, WebKit |
| `projects/comdirect-api` | comdirect API     | – (API only)              |
| `projects/protrader`     | Protrader web app | Chromium                  |

::: warning Skeleton
The addresses of all stages are kept in one place, `systems` in `packages/comdirect/src/systems.ts`, and are still
**placeholders** (`https://<system>.<stage>.placeholder.invalid/`), like the placeholder
selectors marked with `TODO(work PC)`. `cova doctor` fails until the placeholders are replaced.
:::

## Stages

```ts
// projects/protrader/environments/test.ts
import { comdirectEnvironment, systemUrl, testCustomers } from '@comdirect-qa/cova-comdirect';

export default comdirectEnvironment({
  stage: 'test',
  baseUrl: systemUrl('protrader', 'test'), // address from packages/comdirect/src/systems.ts
  credentials: testCustomers('test', ['investor']),
});
```

`comdirectEnvironment` adds the defaults of the stage (`dev`, `feat`, `test`, `prod`): timeouts, accessibility checks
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
import { Tags } from '@comdirect-qa/cova-comdirect';

it('shows the securities account overview', { tag: [Tags.smoke, Tags.prodSafe] }, async ({ actor }) => { ... });
```

## Test customers

Only **test customers** are used, never real customer accounts. Roles: `customer`, `investor`, `admin`.
`testCustomers(stage, roles)` references their credentials as secrets named `<STAGE>_<ROLE>_<USERNAME|PASSWORD>`,
e.g. `TEST_INVESTOR_PASSWORD`. Locally they come from `.env.<stage>` (git-ignored), in Jenkins from the credential
`cova-<stage>-env` – see [CI](./ci#secrets).

## Personas: the actor is the customer

On the test stages there are hundreds of test customers with different characteristics. A test does not pick one by
name; it describes **who** its actor is, and COVA provides a matching customer.

```ts
// src/screenplay/personas.ts
export const personas = definePersonas({
  Kim: Customers.customer(),
  Paul: Customers.investor().with({ products: ['creditCard'] }),
});

// src/test.ts – the test functions of the project
export const { test, it, describe } = withPersonas(personas);

// spec
it('shows the securities account', { tag: [Tags.prodSafe] }, async ({ actorCalled }) => {
  await actorCalled('Paul').attemptsTo(
    LogInToProtrader(), // LogIn.with({ username: Customer.username(), password: Customer.password() })
    Ensure.that(Text.of(SecuritiesAccount.number()), equals(Customer.number())),
  );
});
```

- **On first use** – Paul gets his customer the first time he needs it, and gives it back when he is dismissed at the
  end of the test, also when it fails.
- **Three kinds of actors:**

  | Actor                           | Can                                                             |
  | ------------------------------- | --------------------------------------------------------------- |
  | persona (`Paul`)                | use the environment, **be its own test customer** – no database |
  | special actor `TestDataManager` | use the **database**, hand out test customers – no customer     |
  | any other actor                 | use the environment                                             |

  Database steps are always done by `actorCalled(TestDataManager)`, e.g.
  `ExecuteQuery.of('SELECT … WHERE customer_number = :no', { no: Customer.of('Paul').number() })`.
  A persona that tries gets "Paul is a customer and has no database access".

- **Where customers come from:** the test data procedures on the database `testdata` (search, create, and reserve
  if available – mapped in `comdirectCustomerProcedures`). Without that database, while it can't be reached, and
  always in **production**: the fixed customers above. Production never creates customers.
- **Exclusive for tests that change data:** in a test tagged `@destructive`, a persona gets a customer of its own:
  found and reserved, or newly created. Read-only tests share customers. With only the fixed customers this is not
  possible – the report says so.
- **In the report:** "TestDataManager provides an investor with securitiesAccount for Paul", and an artifact "Test customer of Paul"
  with customer number, attributes, source and warnings – never the password (`Customer.password()` is masked).
- `test.use({ personas: { … } })` sets other personas for one file or `describe` block.

Technical users without a persona keep logging in with environment credentials:

```ts
LogIn.as('admin').using({
  username: LoginPage.username(),
  password: LoginPage.password(),
  submit: LoginPage.submit(),
});
```

## Banking test data

Synthetic identifiers with valid check digits, for forms and API payloads:

```ts
import { germanIban, isin, wkn, isValidIban } from '@comdirect-qa/cova-comdirect';

germanIban(); // 'DE..' – 22 characters, valid check digits
isin(); // 'DE000…' with valid check digit
wkn(); // 6 characters without I and O
```

## Shared Screenplay tasks

- `AcceptCookieConsent.ifShown()` – clicks the consent button if the banner is shown. Set the real selector in
  `CookieConsent.selector` once known.
