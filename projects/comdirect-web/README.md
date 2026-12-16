# comdirect Webseite

Automated tests for comdirect Webseite, based on COVA (Serenity/JS + Playwright Test) and `@comdirect-qa/cova-comdirect`.

> **Status:** skeleton. The addresses of the stages (`systems` in `packages/comdirect/src/systems.ts`) are placeholders
> (`*.placeholder.invalid`), so `cova doctor` fails until the real ones are filled in on the work PC.

```sh
npx cova doctor --stage test        # placeholders, secrets
npx cova run --stage test --tag @smoke
npx cova report
```

Stages: `dev`, `feat`, `test`, `prod`. In `prod` only tests tagged `@prod-safe` run, never `@destructive` ones.
Credentials follow `<STAGE>_<ROLE>_<USERNAME|PASSWORD>` – see `.env.example`.
