# Demoprojekt

Reference project of [COVA](../../README.md): real, passing tests against two public demo applications –
[Sauce Demo](https://www.saucedemo.com), a web shop (web, hybrid and accessibility tests), and
[restful-booker](https://restful-booker.herokuapp.com/apidoc/index.html), a hotel booking API. `npx cova run -p demo`
runs them, `npx cova report -p demo` shows the report; everything else: [Quick start](../../docs/guide/quick-start.md).

Both share the environment `demo`: SauceDemo is its `baseUrl`, restful-booker its `apiUrl`. The project is not
connected to Octane (`"cova": { "octane": false }` in `package.json`).

## Reference for the AI workflow

This project is the worked example of the Copilot workflow (see [AI assistant](../../docs/guide/ai-assistant.md)):

- `qa/features/shop-basics/plan.md` – test plan as written by `/plan-tests` (agent `cova-planner`); all plans,
  exploration reports and page snapshots are listed in `qa/README.md`
- `src/screenplay/shop/{login,inventory,cart,checkout}` – page elements and tasks, selectors taken from
  `cova browser snapshot`
- `spec/web/{login,cart,checkout}.spec.ts` – the resulting specs
- `spec/hybrid/shop/cart/prefilled-cart.spec.ts` – hybrid set-up: `OpenCartPreparedWith` logs in and fills the cart through
  cookie and local storage instead of the UI
- `OpenCart` shows the typical fix of `/fix-test` for a race: wait for the target page instead of sleeping

## Reference for API tests

The guide is [API](../../docs/guide/api.md).

| File                                         | Pattern                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------- |
| `environments/demo.ts`                       | `apiUrl` and the public demo login as `plaintext(…, { reason })`        |
| `src/screenplay/booking/bookings/Booking.ts` | Zod contract (`BookingSchema`) and a `Builder` with `testData` defaults |
| `src/screenplay/booking/bookings/tasks.ts`   | token login, ids in `notes`, clean-up with `ManageCleanup`              |
| `spec/api/booking/bookings/bookings.spec.ts` | status and contract checks with `matchesSchema`                         |

Every booking a test creates is deleted again after the test, also when it fails. The tests that create bookings are
still tagged `@destructive`: they change data on a shared public system.
