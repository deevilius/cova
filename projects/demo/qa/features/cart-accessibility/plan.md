---
type: test-plan
id: demo/cart-accessibility
status: implemented
source: 'User request: "validate the accessibility of the cart page of SauceDemo."'
environment: demo
specs: [spec/web/shop/cart/cart-accessibility.spec.ts]
sessions: []
created: 2026-12-11
---

# Test plan: Cart accessibility

Base URL: https://www.saucedemo.com

## Scenarios

| #   | Test title (it)                                                          | Tags  | Spec file                                     | Preconditions               | Steps (business language)                          | Expected result                                                                      |
| --- | ------------------------------------------------------------------------ | ----- | --------------------------------------------- | --------------------------- | -------------------------------------------------- | ------------------------------------------------------------------------------------ |
| 1   | has no serious accessibility violations when the cart is empty           | @a11y | spec/web/shop/cart/cart-accessibility.spec.ts | role `customer`; empty cart | log in and open the cart without adding products   | the cart page has no serious or critical axe-core accessibility violations           |
| 2   | has no serious accessibility violations when the cart contains a product | @a11y | spec/web/shop/cart/cart-accessibility.spec.ts | role `customer`             | log in, add Sauce Labs Backpack, and open the cart | the populated cart page has no serious or critical axe-core accessibility violations |

## Existing coverage

- `spec/web/accessibility.spec.ts` checks the home page only.
- `spec/web/shop/cart/cart.spec.ts` covers adding products to the cart, but not accessibility.

## Building blocks

- Reuse: `LogInAs('customer')`, `AddToCart('Sauce Labs Backpack')`, `OpenCart()`, and `EnsureAccessible.page({ minImpact: 'serious' })`
- New page elements: none; the existing page-level accessibility check can scan the cart.
- New tasks: none.
- Test data: public demo customer and the existing Sauce Labs Backpack product.

## Open questions

- None. This plan follows the existing SauceDemo accessibility check's serious-impact threshold and environment defaults.

Confidence: 9
