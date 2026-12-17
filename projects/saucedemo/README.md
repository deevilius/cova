# saucedemo

Reference project of [COVA](../../README.md): real, passing web, hybrid and accessibility tests against
[Sauce Demo](https://www.saucedemo.com), a public demo shop. `npx cova run -p saucedemo` runs them,
`npx cova report -p saucedemo` shows the report; everything else: [Quick start](../../docs/guide/quick-start.md).

## Reference for the AI workflow

This project is the worked example of the Copilot workflow (see [AI assistant](../../docs/guide/ai-assistant.md)):

- `qa/features/shop-basics/plan.md` – test plan as written by `/plan-tests` (agent `cova-planner`); all plans,
  exploration reports and page snapshots are listed in `qa/README.md`
- `src/screenplay/{login,inventory,cart,checkout}` – page elements and tasks, selectors taken from
  `cova browser snapshot`
- `spec/web/{login,cart,checkout}.spec.ts` – the resulting specs
- `spec/hybrid/prefilled-cart.spec.ts` – hybrid set-up: `OpenCartPreparedWith` logs in and fills the cart through
  cookie and local storage instead of the UI
- `OpenCart` shows the typical fix of `/fix-test` for a race: wait for the target page instead of sleeping
