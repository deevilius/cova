---
type: exploration
id: saucedemo/2026-12-18-mobile-burger-menu
date: 2026-12-18
charter: 'mobile burger menu'
environment: local
status: open
plans: []
---

# Exploration: mobile burger menu

Base URL: https://www.saucedemo.com

## Findings

| #   | Title                                                  | Category | Severity | Reproduced | Steps (from start URL)                                                                  | Expected                                                     | Actual                                                                                                   | Evidence                              |
| --- | ------------------------------------------------------ | -------- | -------- | ---------- | --------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- | ------------------------------------- |
| 1   | Backtrace telemetry requests fail during the menu flow | network  | low      | yes        | 1. Open `/` 2. log in as `standard_user` 3. open the burger menu 4. inspect requests    | Optional telemetry should not create failed browser requests | Several POST requests to `events.backtrace.io/api/*` return 401; no visible effect on the menu           | ![screenshot](assets/mobile-menu.png) |
| 2   | Browser reports an unload Permissions Policy violation | console  | low      | yes        | 1. Open `/` 2. log in as `standard_user` 3. open the burger menu 4. inspect the console | The page should run without browser policy violations        | Console reports `Permissions policy violation: unload is not allowed in this document`; menu still works | ![screenshot](assets/mobile-menu.png) |

Both diagnostics were present before the burger menu was opened and remained during the menu flow; they are not attributed to the menu interaction itself.

## Not reproduced

- None.

## Not checked

- Native mobile devices, iOS/Safari, and browsers other than Chromium.
- Logout and Reset App State actions.

## Suggestions for regression tests

- No menu regression test is suggested from these diagnostics. The menu opened and closed with Escape, its nested catalog options expanded, and a nested option navigated successfully.

Confidence: 9
