<!-- Written by "cova qa index" – do not edit by hand. Layout: docs/decisions/0002-qa-artifact-layout.md -->

# Test artefacts of saucedemo

## Test plans

| Feature | Status | Specs | Source |
| --- | --- | --- | --- |
| [Cart accessibility](features/cart-accessibility/plan.md) | implemented | `spec/web/cart-accessibility.spec.ts` | User request: "validate the accessibility of the cart page of SauceDemo." |
| [Required checkout information](features/checkout-required-information/plan.md) | reviewed | – | acceptance criterion "if the user forgets to input checkout informations there should be red errors." |
| [Footer copyright](features/footer-copyright/plan.md) | implemented | `spec/web/footer-copyright.spec.ts` | User request: test the footer copyright text, using the current year. |
| [Product overview accessibility](features/product-overview-accessibility/plan.md) | implemented | `spec/web/product-overview-a11y.spec.ts` | User request: "write a11y tests for SauceDemo the product overview" |
| [Shop basics (login, cart, checkout)](features/shop-basics/plan.md) | implemented | `spec/web/login.spec.ts`, `spec/web/cart.spec.ts`, `spec/web/checkout.spec.ts` | acceptance criteria "A customer can log in, put products into the cart and order them; locked-out users and missing shipping data are rejected with a clear message." |

## Exploration sessions

| Date | Session | Findings | Status | Charter |
| --- | --- | --- | --- | --- |
| 2026-12-16 | [Login mask](sessions/2026-12-16-login-mask/report.md) | 1 | open | Explore the login mask |
| 2026-12-14 | [Login](sessions/2026-12-14-login/report.md) | 1 | open | Login form validation and mobile layout |
| 2026-12-14 | [product overview](sessions/2026-12-14-product-overview/report.md) | 2 | open | product overview |

## Page snapshots

| Stage | Page | URL | Captured |
| --- | --- | --- | --- |
| local | [login](pages/local/login.yml) | `/` | 2026-12-16 |
