---
type: test-case
id: SAUCE-TC-0003
title: A customer can add products to the cart
capability: cart
kind: automated
priority: critical
regression: true
specs:
  - 'spec/web/shop/cart/cart.spec.ts#lets a customer add products to the cart'
status: reviewed
---

# A customer can add products to the cart

## Preconditions

- logged in as `customer`, the cart is empty

## Steps

1. Add "Sauce Labs Backpack" and "Sauce Labs Bike Light" to the cart
2. Open the cart

## Expected results

- the cart badge shows 2
- the cart lists "Sauce Labs Backpack" and "Sauce Labs Bike Light"
