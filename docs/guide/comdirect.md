# comdirect

`@comdirect-qa/cova-comdirect` holds the conventions shared by the comdirect test projects:

| Project                  | Tests             | Browsers                  |
| ------------------------ | ----------------- | ------------------------- |
| `projects/comdirect-web` | comdirect website | Chromium, Firefox, WebKit |
| `projects/comdirect-api` | comdirect API     | – (API only)              |
| `projects/protrader`     | Protrader web app | Chromium                  |

::: warning Skeleton
Without address patterns every address is a **placeholder** (`https://<system>.<environment>.placeholder.invalid/`),
like the placeholder selectors marked with `TODO(work PC)`. `cova doctor` fails until the patterns are entered.
:::

## Test environments

An environment is a stage with two digits. The same number belongs together: website and Protrader on `test21` use the
API on `test21`.

| Environment | Used by       | What runs there                                       | AI agents              |
| ----------- | ------------- | ----------------------------------------------------- | ---------------------- |
| `devxx`     | one team      | development, before the team branch                   | click freely           |
| `featxx`    | one developer | a feature                                             | click freely           |
| `testxx`    | one team      | the team branch                                       | click freely           |
| `test00`    | all teams     | the acceptance branch: the coming release             | ask before every click |
| `test19`    | all teams     | the release in production; tests may change data here | ask before every click |

COVA does not run against production.

```ts
// projects/protrader/environments/index.ts – no file per environment
export const environments = comdirectEnvironments({ system: 'protrader', roles: ['investor'] });
```

```sh
npx cova run -p protrader                 # test00, the default
npx cova run -p protrader --stage test21  # any other number, without setting it up first
npx cova run -p protrader --stage all     # test00 and test19, the listed ones
```

Overviews and Studio offer a short list: `test00`, `test19` and your own. Enter your numbers once in Studio under
**Connections › Test environments** (or as `COVA_TEAM` and `COVA_DEVELOPER`): team 21 adds `dev21` and `test21`,
developer 07 adds `feat07`. For any other number choose **Other…** in the stage list and type the name. `settings` of `comdirectEnvironments` adds what else an environment
needs, e.g. `databases`, for all of them or depending on the name.

### Addresses

Real addresses are internal host names and stay out of the repository. Each system has one pattern, `{env}` stands for
the name of the environment:

| Variable                   | Example                                                                                           |
| -------------------------- | ------------------------------------------------------------------------------------------------- |
| `COMDIRECT_WEB_URL`        | `https://web.{env}.example.com/`                                                                  |
| `COMDIRECT_API_URL`        | `https://api.{env}.example.com/`                                                                  |
| `PROTRADER_URL`            | `https://protrader.{env}.example.com/`                                                            |
| `COMDIRECT_URL_EXCEPTIONS` | single addresses that differ: `protrader:test19=https://trader.example.com/`, separated by commas |

Enter them once in Studio under **Connections › Test environments**. They can also come from environment variables or a
git-ignored `.env` in the repository root, which win over Studio. In Jenkins they come from the credential
`cova-addresses-env` ([CI](./ci#secrets)). `npx cova doctor --stage test21` shows the resulting addresses.

### Production guard rails

There is no `prod` environment, but `comdirectEnvironment({ stage: 'prod', … })` still sets the guard rails, should one
ever be added – they can be extended but not switched off:

- only tests tagged `@prod-safe` run, tests tagged `@destructive` never,
- all databases are read-only,
- AI agents have no access.

## Tags

| Tag            | Meaning                                                                        |
| -------------- | ------------------------------------------------------------------------------ |
| `@smoke`       | fast availability check, after every deployment                                |
| `@regression`  | full functional regression                                                     |
| `@prod-safe`   | read-only, no side effects, test customers only – the only tests run in `prod` |
| `@destructive` | places orders, transfers money or changes master data – never in `prod`        |
| `@a11y`        | accessibility (BFSG / WCAG 2.1 AA)                                             |
| `@next`        | for the coming release – not on `test19`                                       |
| `@outgoing`    | behaviour the coming release changes – only on `test19`                        |

```ts
import { Tags } from '@comdirect-qa/cova-comdirect';

it('shows the securities account overview', { tag: [Tags.smoke, Tags.prodSafe] }, async ({ actor }) => { ... });
```

### Tests for the coming release

`test19` has the release in production, all other environments the coming one. One set of tests serves both:

- A test for something **new** gets `Tags.next` beside its other tags. It is merged as usual and does not run on
  `test19` until the release.
- When existing behaviour **changes**, the old test gets `Tags.outgoing` and from then on runs only on `test19`. The
  new behaviour gets a test of its own with `Tags.next`.

```ts
it('shows the new order fee', { tag: [Tags.regression, Tags.next] }, async ({ actorCalled }) => { ... });
it('shows the old order fee', { tag: [Tags.regression, Tags.outgoing] }, async ({ actorCalled }) => { ... });
```

COVA skips a test in the wrong environment, also when it is started directly. After the release,
[`cova release finish`](../cli.md#release) clears the tags – see [Releases](./releases.md#after-a-release). Only one
coming release is in work at a time.

## Mocked TANs

The test environments accept TANs of a fixed pattern. `Tan.mocked()` is one, for all applications:

```ts
import { Tan } from '@comdirect-qa/cova-comdirect';

Enter.theValue(Tan.mocked()).into(TransferForm.tan());
```

The pattern stays out of the repository: enter it once in Studio under **Connections › Test environments** (or as
`COVA_TAN_PATTERN`; in Jenkins it belongs to the credential `cova-addresses-env`). `#` stands for any digit, everything
else is used as it is, e.g. `12####`. Reports never show the TAN, and in production `Tan.mocked()` fails.

## Test customers

Only **test customers** are used, never real customer accounts. Roles: `customer`, `investor`, `admin`.
Every environment has its own test customers and passwords, in secrets named
`<ENVIRONMENT>_<ROLE>_<USERNAME|PASSWORD>`, e.g. `TEST21_INVESTOR_PASSWORD`. Locally they come from `.env.test21` in the
project (git-ignored), in Jenkins from the credential `cova-test21-env` – see [CI](./ci#secrets).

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
