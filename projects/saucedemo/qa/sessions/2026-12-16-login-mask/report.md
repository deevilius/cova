---
type: exploration
id: saucedemo/2026-12-16-login-mask
date: 2026-12-16
charter: Explore the login mask
environment: local
status: open
plans: []
---

# Exploration: Login mask

Base URL: https://www.saucedemo.com

## Findings

| #   | Title                                              | Category | Severity | Reproduced | Steps (from start URL)                                      | Expected                                                                    | Actual                                                                                                                       | Evidence                           |
| --- | -------------------------------------------------- | -------- | -------- | ---------- | ----------------------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 1   | Login page loads with browser and telemetry errors | console  | low      | yes        | 1. Open `/` 2. Observe browser console and network requests | The login page loads without JavaScript errors or failed telemetry requests | Console reports a permissions-policy violation for `unload`; two Backtrace telemetry POST requests return `401 Unauthorized` | ![3](assets/3-console-network.png) |

## Not reproduced

- None.

## Not checked

- No data-changing login flows beyond the public demo credentials.
- No additional browsers were tested.

## Checked without findings

- Submitting the empty form shows `Epic sadface: Username is required`.
- Invalid credentials show `Epic sadface: Username and password do not match any user in this service`.
- `locked_out_user` shows `Epic sadface: Sorry, this user has been locked out.`
- The login mask remains usable at the 375 px mobile viewport.

## Suggestions for regression tests

- `keeps the login page free of JavaScript and failed telemetry requests` <- finding #1

Confidence: 9
