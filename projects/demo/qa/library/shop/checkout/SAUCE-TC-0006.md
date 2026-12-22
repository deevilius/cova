---
type: test-case
id: SAUCE-TC-0006
title: The checkout asks for the first name when it is missing
capability: checkout
kind: automated
priority: medium
regression: true
specs:
  - 'spec/web/shop/checkout/checkout.spec.ts#asks for the first name when it is missing'
status: reviewed
---

# The checkout asks for the first name when it is missing

## Preconditions

- logged in as `customer`, a product is in the cart

## Steps

1. Open the cart and start the checkout
2. Continue without entering any information

## Expected results

- the error "Error: First Name is required" is shown and the checkout does not continue
