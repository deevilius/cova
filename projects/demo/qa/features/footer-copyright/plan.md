---
type: test-plan
id: demo/footer-copyright
status: implemented
source: 'User request: test the footer copyright text, using the current year.'
environment: demo
specs: [spec/web/shop/inventory/footer-copyright.spec.ts]
sessions: []
created: 2026-12-15
---

# Test plan: Footer copyright

Base URL: https://www.saucedemo.com

## Scenarios

| #   | Test title (it)                                                                 | Tags        | Spec file                                        | Preconditions           | Steps (business language)                   | Expected result                                                                                                                                           |
| --- | ------------------------------------------------------------------------------- | ----------- | ------------------------------------------------ | ----------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | shows the current-year copyright and policy text in the product overview footer | @regression | spec/web/shop/inventory/footer-copyright.spec.ts | logged in as `customer` | log in and view the product overview footer | the footer shows “© <current year> Sauce Labs. All Rights Reserved. Terms of Service \| Privacy Policy”, with the year matching the current calendar year |

## Existing coverage

- No existing tests check the product overview footer copyright text.
- The product overview footer currently shows the requested text as plain text.

## Exploration notes

- Default environment: `demo` (`https://www.saucedemo.com`); `customer` is the public demo role.
- The product overview was inspected after signing in as `customer`.
- The footer text is rendered in the element with `data-test="footer-copy"`.

## Building blocks

- Reuse: `LogInAs('customer')`.
- New page element: footer copyright text, located by `By.css('[data-test="footer-copy"]')` from the inspected page.
- New tasks: none.
- Test data: public demo customer role; no additional data.

## Open questions

- None.

Confidence: 10
