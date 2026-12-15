# Exploration: Login

Project: saucedemo Environment: local (https://www.saucedemo.com) Date: 2026-12-14  
Focus / charter: Login form validation and mobile layout

## Findings

| #   | Title                                                     | Category   | Severity | Reproduced | Steps (from start URL)                                                                          | Expected                                                                                           | Actual                                                                                                        | Evidence                                                  |
| --- | --------------------------------------------------------- | ---------- | -------- | ---------- | ----------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1   | Whitespace-only username is treated as an invalid account | validation | medium   | yes        | 1. Open `/` 2. Enter three spaces as username 3. Enter the public demo password 4. Select Login | Whitespace-only input should be treated as missing; empty submission shows “Username is required.” | The username field appears empty, but the form reports “Username and password do not match any user” instead. | `target/playwright-cli/explore/1-whitespace-username.png` |

## Not reproduced

- None.

## Not checked

- Long or special-character usernames, and the error state on mobile.
- Missing-password submission; the browser CLI could not fill an empty string, so this case was not verified.

## Suggestions for regression tests

- Rejects a whitespace-only username with the required-username message ← finding #1

Confidence: 8
