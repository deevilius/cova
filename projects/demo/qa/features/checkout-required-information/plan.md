---
type: test-plan
id: demo/checkout-required-information
status: reviewed
source: 'acceptance criterion "if the user forgets to input checkout informations there should be red errors."'
environment: demo
specs: []
sessions: []
created: 2026-12-16
---

# Test plan: Required checkout information

Base URL: https://www.saucedemo.com

## Scenarios

| #   | Test title (it)                                   | Tags        | Spec file                               | Preconditions                             | Steps (business language)                                 | Expected result                                                                          |
| --- | ------------------------------------------------- | ----------- | --------------------------------------- | ----------------------------------------- | --------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| 1   | shows a red error when the first name is missing  | @regression | spec/web/shop/checkout/checkout.spec.ts | logged in as `customer`, Backpack in cart | open checkout and continue without entering information   | stays on "Checkout: Your Information"; a red alert says "Error: First Name is required"  |
| 2   | shows a red error when the last name is missing   | @regression | spec/web/shop/checkout/checkout.spec.ts | logged in as `customer`, Backpack in cart | open checkout, enter a first name, then continue          | stays on "Checkout: Your Information"; a red alert says "Error: Last Name is required"   |
| 3   | shows a red error when the postal code is missing | @regression | spec/web/shop/checkout/checkout.spec.ts | logged in as `customer`, Backpack in cart | open checkout, enter a first and last name, then continue | stays on "Checkout: Your Information"; a red alert says "Error: Postal Code is required" |

## Building blocks

- Reuse: `LogInAs('customer')`, `AddToCart('Sauce Labs Backpack')`, `OpenCart()`, `StartCheckout()`, `ContinueWithoutInformation()`, and `CheckoutPage.errorMessage()`.
- New tasks: small Screenplay tasks to enter only the first name, and to enter the first and last names, before using `ContinueWithoutInformation()`.
- Error styling: extend the checkout page building block to assert the error alert's red background. The live page exposes the alert as `role="alert"` with `data-test="error"`; its surrounding error area has a red background (`rgb(226, 35, 26)`). Confirm the exact container relationship when implementing the style question.
- Test data: generate any entered names with `testData`; leave the required field under test empty.

The existing checkout test already checks the first-name error text. Scenario 1 adds the missing red-style assertion; scenarios 2 and 3 cover the other required fields.

## Open questions

- None. The live checkout form identifies First Name, Last Name, and Zip/Postal Code as required fields.

Confidence: 9
