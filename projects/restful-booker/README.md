# restful-booker

API reference project of [COVA](../../README.md): real, passing API tests against
[restful-booker](https://restful-booker.herokuapp.com/apidoc/index.html), a public demo API for hotel bookings.
`npx cova run -p restful-booker` runs them, `npx cova report -p restful-booker` shows every request and response; the
guide is [API](../../docs/guide/api.md).

## What it shows

| File                                 | Pattern                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `environments/test.ts`               | API-only environment (`apiUrl`), public demo login as `plaintext(…, { reason })` |
| `src/screenplay/bookings/Booking.ts` | Zod contract (`BookingSchema`) and a `Builder` with `testData` defaults          |
| `src/screenplay/bookings/tasks.ts`   | token login, ids in `notes`, clean-up with `ManageCleanup`                       |
| `spec/api/bookings.spec.ts`          | status and contract checks with `matchesSchema`                                  |

Every booking a test creates is deleted again after the test, also when it fails. The tests that create bookings are
still tagged `@destructive`: they change data on a shared public system.
