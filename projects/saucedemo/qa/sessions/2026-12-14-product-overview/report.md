---
type: exploration
id: saucedemo/2026-12-14-product-overview
date: 2026-12-14
charter: 'product overview'
environment: local
status: open
plans: []
---

# Exploration: product overview

Base URL: https://www.saucedemo.com

## Findings

| #   | Title                                                  | Category | Severity | Reproduced | Steps (from start URL)                                                                 | Expected                                                     | Actual                                                                                       | Evidence                                                |
| --- | ------------------------------------------------------ | -------- | -------- | ---------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 1   | Backtrace telemetry requests fail repeatedly           | network  | low      | yes        | 1. Open `/` 2. log in as `standard_user` 3. open `/inventory.html` 4. inspect requests | Optional telemetry should not create failed browser requests | Multiple POST requests to `events.backtrace.io/api/*` fail with `net::ERR_NAME_NOT_RESOLVED` | ![screenshot](assets/repro-mobile-product-overview.png) |
| 2   | Browser reports an unload Permissions Policy violation | console  | low      | yes        | 1. Open `/` 2. log in as `standard_user` 3. open `/inventory.html` 4. inspect console  | The page should run without browser policy violations        | Console reports `Permissions policy violation: unload is not allowed in this document`       | ![screenshot](assets/repro-mobile-product-overview.png) |

## Not reproduced

- None.

## Not checked

- Checkout, payments, order submission and deletion flows were out of scope.
- Data-changing actions such as adding products to the cart were not used for findings.
- Cross-browser coverage was limited to the Chromium session.

## Suggestions for regression tests

- lets a customer load the product overview without failed telemetry requests ← finding #1
- lets a customer load the product overview without browser console violations ← finding #2
- lets a customer sort the product overview by name and price ← existing core behavior, not based on a finding

Confidence: 8
