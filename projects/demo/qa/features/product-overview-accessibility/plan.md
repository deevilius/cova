---
type: test-plan
id: demo/product-overview-accessibility
status: implemented
source: 'User request: "write a11y tests for SauceDemo the product overview"'
environment: demo
specs: [spec/web/shop/inventory/product-overview-a11y.spec.ts]
sessions: []
created: 2026-12-11
---

# Test plan: Product overview accessibility

Base URL: https://www.saucedemo.com

## Scenarios

| #   | Test title                                                       | Tags  | Spec file                                             | Preconditions               | Steps (business language)                      | Expected result                                                                  |
| --- | ---------------------------------------------------------------- | ----- | ----------------------------------------------------- | --------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------- |
| 1   | lets a customer view an accessible product overview              | @a11y | spec/web/shop/inventory/product-overview-a11y.spec.ts | role `customer`; empty cart | log in and view the product overview           | the overview has no serious or critical axe-core accessibility violations        |
| 2   | lets a customer view an accessible overview with an item in cart | @a11y | spec/web/shop/inventory/product-overview-a11y.spec.ts | role `customer`             | log in, add Sauce Labs Backpack, view overview | the overview with the populated cart state has no serious or critical violations |

## Existing coverage

- `spec/web/accessibility.spec.ts` checks the Saucedemo home/login page only.
- `spec/web/shop/cart/cart.spec.ts` covers adding products to the cart.
- `spec/web/shop/cart/cart-accessibility.spec.ts` checks the cart page in empty and populated states.
- The product overview/inventory page has no dedicated accessibility coverage.

## Exploration notes

- Base URL: `https://www.saucedemo.com`
- Public demo customer: `standard_user`
- The overview snapshot shows the `Products` heading, six product cards, an add-to-cart button for each product,
  a sort combobox named `Sort products`, a cart control, and footer links.
- The product overview use the app's `data-test` attributes. Existing inventory elements use
  `[data-test="title"]`, `[data-test="inventory-item"]`, `[data-test="inventory-item-name"]`,
  `[data-test="shopping-cart-link"]`, and `[data-test="shopping-cart-badge"]`.
- `playwright-cli` identified the sort control as `[data-test="product-sort-container"]`.

## Building blocks

- Reuse: `LogInAs('customer')`, `AddToCart('Sauce Labs Backpack')`, and
  `EnsureAccessible.page({ minImpact: 'serious' })`
- New page elements: none beyond existing inventory elements; the overview accessibility scan can use the existing
  `InventoryPage` building blocks
- New tasks: none
- Test data: public demo customer role and Sauce Labs Backpack

## Open questions

- None. The plan follows the existing Saucedemo accessibility threshold of serious-impact violations.

Confidence: 9
