---
type: test-plan
id: demo/shop-basics
status: implemented
source: 'acceptance criteria "A customer can log in, put products into the cart and order them; locked-out users and missing shipping data are rejected with a clear message."'
environment: demo
specs:
  - spec/web/shop/login/login.spec.ts
  - spec/web/shop/cart/cart.spec.ts
  - spec/web/shop/checkout/checkout.spec.ts
sessions: []
created: 2026-12-11
---

# Test plan: Shop basics (login, cart, checkout)

Example output of `/plan-tests` – reviewed and implemented with `/write-test`.

Base URL: https://www.saucedemo.com

## Scenarios

| #   | Test title (it)                                | Tags        | Spec file                               | Preconditions               | Steps                                         | Expected result                                |
| --- | ---------------------------------------------- | ----------- | --------------------------------------- | --------------------------- | --------------------------------------------- | ---------------------------------------------- |
| 1   | lets a customer log in and see the products    | @smoke      | spec/web/shop/login/login.spec.ts       | role `customer`             | log in                                        | title "Products"                               |
| 2   | rejects a locked-out user with a clear message | @regression | spec/web/shop/login/login.spec.ts       | role `lockedOut`            | log in                                        | error contains "this user has been locked out" |
| 3   | lets a customer add products to the cart       | @smoke      | spec/web/shop/cart/cart.spec.ts         | logged in                   | add Backpack + Bike Light, open cart          | badge "2", both items in the cart              |
| 4   | lets a customer order a product                | @regression | spec/web/shop/checkout/checkout.spec.ts | logged in, Backpack in cart | checkout with generated customer data, finish | total "$32.39", "Thank you for your order!"    |
| 5   | asks for the first name when it is missing     | @regression | spec/web/shop/checkout/checkout.spec.ts | logged in, item in cart     | checkout, continue without data               | "Error: First Name is required"                |

## Building blocks

- Reuse: `NavigateTo.homePage()`, `LogIn.as(role)`, `testData`
- New page elements (selectors from `playwright-cli snapshot`; the shop uses `data-test` attributes):
  `LoginPage`, `InventoryPage`, `CartPage`, `CheckoutPage`
- New tasks: `LogInAs(role)`, `AddToCart(...names)`, `OpenCart()`, `StartCheckout()`,
  `EnterCustomerInformation(customer)`, `ContinueWithoutInformation()`, `FinishOrder()`
- Test data: public demo users in `environments/*.ts` via `plaintext(...)`; customer data from `testData`

## Open questions

- none (public demo shop, no data to clean up – orders are not persisted)

Confidence: 9
