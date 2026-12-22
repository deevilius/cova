---
type: test-case
id: SAUCE-TC-0001
title: A customer can log in and see the products
capability: login
kind: automated
priority: critical
regression: true
specs:
  - 'spec/web/shop/login/login.spec.ts#lets a customer log in and see the products'
status: reviewed
---

# A customer can log in and see the products

## Preconditions

- the user `customer` of the stage exists and is not locked

## Steps

1. Open the shop
2. Log in as `customer`

## Expected results

- the product overview opens with the title "Products"
