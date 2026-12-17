# saucedemo

Automated tests based on [COVA](https://serenity-js.org) (Serenity/JS + Playwright Test).

```sh
npm install
npx playwright install chromium
npx cova doctor          # check environments and secrets
npx cova run             # run all tests against the default environment
npx cova run --stage local --tag @smoke
npx cova report          # open the Serenity/JS report
```

Scaffold more:

```sh
npx cova new stage staging --base-url https://staging.example.com
npx cova new spec web checkout
```

## Reference for the AI workflow

This project is the worked example of the Copilot workflow (see `docs/guide/ai-assistant.md`):

- `qa/features/shop-basics/plan.md` – test plan as written by `/plan-tests` (agent `cova-planner`); all plans,
  exploration reports and page snapshots are listed in `qa/README.md`
- `src/screenplay/{login,inventory,cart,checkout}` – page elements and tasks, selectors taken from
  `cova browser snapshot`
- `spec/web/{login,cart,checkout}.spec.ts` – the resulting specs
- `spec/hybrid/prefilled-cart.spec.ts` – hybrid set-up: `OpenCartPreparedWith` logs in and fills the cart through
  cookie and local storage instead of the UI
- `OpenCart` shows the typical fix of `/fix-test` for a race: wait for the target page instead of sleeping
