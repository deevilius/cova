---
type: test-case
id: SAUCE-TC-0002
title: A locked-out user is rejected with a clear message
capability: login
kind: automated
priority: high
regression: true
specs:
  - 'spec/web/shop/login/login.spec.ts#rejects a locked-out user with a clear message'
status: reviewed
---

# A locked-out user is rejected with a clear message

## Preconditions

- the user `lockedOut` of the stage is locked

## Steps

1. Open the shop
2. Log in as `lockedOut`

## Expected results

- the login page stays open
- the error message says that this user has been locked out
