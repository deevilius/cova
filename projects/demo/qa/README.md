<!-- Written by "cova qa index" – do not edit by hand. Layout: docs/decisions/0002-qa-artifact-layout.md -->

# Test artefacts of demo

## Test plans

| Feature | Status | Specs | Source |
| --- | --- | --- | --- |
| [Cart accessibility](features/cart-accessibility/plan.md) | implemented | `spec/web/cart-accessibility.spec.ts` | User request: "validate the accessibility of the cart page of SauceDemo." |
| [Required checkout information](features/checkout-required-information/plan.md) | reviewed | – | acceptance criterion "if the user forgets to input checkout informations there should be red errors." |
| [Footer copyright](features/footer-copyright/plan.md) | implemented | `spec/web/footer-copyright.spec.ts` | User request: test the footer copyright text, using the current year. |
| [Retrieving a nonexistent booking](features/nonexistent-booking/plan.md) | draft | – | User request: retrieve a booking that does not exist |
| [Product overview accessibility](features/product-overview-accessibility/plan.md) | implemented | `spec/web/product-overview-a11y.spec.ts` | User request: "write a11y tests for SauceDemo the product overview" |
| [Shop basics (login, cart, checkout)](features/shop-basics/plan.md) | implemented | `spec/web/login.spec.ts`, `spec/web/cart.spec.ts`, `spec/web/checkout.spec.ts` | acceptance criteria "A customer can log in, put products into the cart and order them; locked-out users and missing shipping data are rejected with a clear message." |

## Exploration sessions

| Date | Session | Findings | Status | Charter |
| --- | --- | --- | --- | --- |
| 2026-12-18 | [mobile burger menu](sessions/2026-12-18-mobile-burger-menu/report.md) | 2 | open | mobile burger menu |
| 2026-12-16 | [Login mask](sessions/2026-12-16-login-mask/report.md) | 1 | open | Explore the login mask |
| 2026-12-14 | [Login](sessions/2026-12-14-login/report.md) | 1 | open | Login form validation and mobile layout |
| 2026-12-14 | [product overview](sessions/2026-12-14-product-overview/report.md) | 2 | open | product overview |

## Page snapshots

| Stage | Page | URL | Captured |
| --- | --- | --- | --- |
| demo | [login](pages/demo/login.yml) | `/` | 2026-12-16 |

## Test library

| Capability | Id | Title | Kind | Priority | Regression | Status | Octane |
| --- | --- | --- | --- | --- | --- | --- | --- |
| cart | [SAUCE-TC-0003](library/cart/SAUCE-TC-0003.md) | A customer can add products to the cart | automated | critical | yes | reviewed | – |
| cart | [SAUCE-TC-0004](library/cart/SAUCE-TC-0004.md) | A customer can remove a product from the cart | manual | medium | yes | draft | – |
| checkout | [SAUCE-TC-0005](library/checkout/SAUCE-TC-0005.md) | A customer can order a product | automated | critical | yes | reviewed | – |
| checkout | [SAUCE-TC-0006](library/checkout/SAUCE-TC-0006.md) | The checkout asks for the first name when it is missing | automated | medium | yes | reviewed | – |
| login | [SAUCE-TC-0001](library/login/SAUCE-TC-0001.md) | A customer can log in and see the products | automated | critical | yes | reviewed | – |
| login | [SAUCE-TC-0002](library/login/SAUCE-TC-0002.md) | A locked-out user is rejected with a clear message | automated | high | yes | reviewed | – |
