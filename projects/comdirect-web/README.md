# comdirect Webseite

Automated tests for comdirect Webseite, based on Tyrell (Serenity/JS + Playwright Test) and `@comdirect-qa/tyrell-comdirect`.

> **Status:** skeleton. The environments in `environments/` contain placeholder addresses
> (`*.placeholder.invalid`), so `tyrell doctor` fails until the real ones are filled in on the work PC.

```sh
npx tyrell doctor --env int        # placeholders, secrets
npx tyrell run --env int --tag @smoke
npx tyrell report
```

Stages: `dev`, `int`, `abn`, `prod`. In `prod` only tests tagged `@prod-safe` run, never `@destructive` ones.
Credentials follow `<STAGE>_<ROLE>_<USERNAME|PASSWORD>` – see `.env.example`.
