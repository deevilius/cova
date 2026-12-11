# comdirect Webseite

Automated tests for comdirect Webseite, based on Voight (Serenity/JS + Playwright Test) and `@comdirect-qa/voight-comdirect`.

> **Status:** skeleton. The environments in `environments/` contain placeholder addresses
> (`*.placeholder.invalid`), so `voight doctor` fails until the real ones are filled in on the work PC.

```sh
npx voight doctor --env int        # placeholders, secrets
npx voight run --env int --tag @smoke
npx voight report
```

Stages: `dev`, `int`, `abn`, `prod`. In `prod` only tests tagged `@prod-safe` run, never `@destructive` ones.
Credentials follow `<STAGE>_<ROLE>_<USERNAME|PASSWORD>` – see `.env.example`.
