---
type: test-case
id: SAUCE-TC-0005
title: A customer can order a product
capability: checkout
kind: automated
priority: critical
regression: true
specs:
  - 'spec/web/shop/checkout/checkout.spec.ts#lets a customer order a product'
status: reviewed
---

# A customer can order a product

## Preconditions

- logged in as `customer`, "Sauce Labs Backpack" is in the cart

## Steps

1. Open the cart and start the checkout
2. Enter first name, last name and postal code (generated test data)
3. Continue to the overview
4. Finish the order

## Expected results

- the overview shows the total "$32.39"
- the confirmation says "Thank you for your order!"
