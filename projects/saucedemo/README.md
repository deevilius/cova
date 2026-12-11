# saucedemo

Automated tests based on [Voight](https://serenity-js.org) (Serenity/JS + Playwright Test).

```sh
npm install
npx playwright install chromium
npx voight doctor          # check environments and secrets
npx voight run             # run all tests against the default environment
npx voight run --env local --tag @smoke
npx voight report          # open the Serenity/JS report
```

Scaffold more:

```sh
npx voight new env staging --base-url https://staging.example.com
npx voight new spec web checkout
```
