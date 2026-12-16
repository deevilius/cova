# restful-booker

API reference project of [COVA](../../README.md): real, passing API tests against
[restful-booker](https://restful-booker.herokuapp.com/apidoc/index.html), a public demo API for hotel bookings.

```sh
npx cova doctor -p restful-booker          # check the environment
npx cova run -p restful-booker             # run all tests against the stage test
npx cova run -p restful-booker --tag @smoke
npx cova report -p restful-booker          # open the Serenity/JS report with every request and response
```

## What it shows

| File                                 | Pattern                                                                          |
| ------------------------------------ | -------------------------------------------------------------------------------- |
| `environments/test.ts`               | API-only environment (`apiUrl`), public demo login as `plaintext(…, { reason })` |
| `src/screenplay/bookings/Booking.ts` | Zod contract (`BookingSchema`) and a `Builder` with `testData` defaults          |
| `src/screenplay/bookings/tasks.ts`   | token login, ids in `notes`, clean-up with `ManageCleanup`                       |
| `spec/api/bookings.spec.ts`          | status and contract checks with `matchesSchema`                                  |

Every booking a test creates is deleted again after the test, also when it fails. The tests that create bookings are
still tagged `@destructive`: they change data on a shared public system.
