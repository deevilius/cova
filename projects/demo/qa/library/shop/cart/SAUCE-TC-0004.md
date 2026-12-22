---
type: test-case
id: SAUCE-TC-0004
title: A customer can remove a product from the cart
capability: cart
kind: manual
priority: medium
regression: true
specs: []
status: draft
---

# A customer can remove a product from the cart

Not automated yet – a manual case of the library. Automate it with `/write-test`, then set `kind: automated`.

## Preconditions

- logged in as `customer`, "Sauce Labs Backpack" is in the cart

## Steps

1. Open the cart
2. Select "Remove" next to "Sauce Labs Backpack"

## Expected results

- the product is no longer in the cart
- the cart badge disappears
