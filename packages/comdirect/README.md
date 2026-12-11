# @comdirect-qa/voight-comdirect

comdirect conventions for [Voight](../../README.md), shared by the test projects (website, API, Protrader):

- `comdirectEnvironment({ stage, ... })` – stages `dev`, `int`, `abn`, `prod` with defaults. Production only runs `@prod-safe` tests, never `@destructive` ones, and all its databases are read-only.
- `testCustomers(stage, roles)` – credentials of **test** customers (`kunde`, `depotkunde`, `admin`) as secrets named `<STAGE>_<ROLE>_<USERNAME|PASSWORD>`.
- `Tags` – `@smoke`, `@regression`, `@prod-safe`, `@destructive`, `@a11y`.
- Banking test data: `germanIban()`, `isin()`, `wkn()` and validators (synthetic, check digits valid).
- `AcceptCookieConsent` – placeholder selector, set the real one on the work PC.
