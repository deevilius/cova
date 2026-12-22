---
type: test-plan
id: demo/nonexistent-booking
status: draft
source: 'User request: retrieve a booking that does not exist'
environment: demo
specs: []
sessions: []
created: 2026-12-18
---

# Test plan: Retrieving a nonexistent booking

Base URL: https://restful-booker.herokuapp.com/

## Scenarios

| #   | Test title (it)                                 | Tags        | Spec file                                  | Preconditions                                             | Steps (business language)                                                 | Expected result                 |
| --- | ----------------------------------------------- | ----------- | ------------------------------------------ | --------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------- |
| 1   | returns not found when a booking does not exist | @regression | spec/api/booking/bookings/bookings.spec.ts | Select a booking ID absent from the current booking list. | Retrieve the booking list, choose an unused ID, and request that booking. | The API responds with HTTP 404. |

## Building blocks

- Reuse: Serenity/JS REST `GetRequest`, `Send`, and `LastResponse`, following the existing booking API tests.
- New page elements: none.
- New tasks: no booking creation is needed; select an unused ID from `GET /booking` before requesting it.
- Test data: an ID confirmed absent from the booking list at test time.

## Open questions

- The expected error response body is not specified; this plan asserts the HTTP status only.

Confidence: 8/10
