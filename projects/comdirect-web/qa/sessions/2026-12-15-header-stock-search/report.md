---
type: exploration
id: comdirect-web/2026-12-15-header-stock-search
date: 2026-12-15
charter: 'Stock search in the header'
environment: prod
status: triaged
plans: []
---

# Exploration: Header stock search

Base URL: public production website (user-supplied URL https://www.comdirect.de; the COVA production stage was
still a placeholder)

## Findings

No reproducible findings.

Checked stock name (`Siemens`), WKN (`723610`), ISIN (`DE0007236101`), and the visible search control (`SAP`); each opened the corresponding stock page. An unmatched query and a whitespace-only query produced a 0-results page. At 375×812, the search was available from the mobile main menu and returned the expected stock page.

## Not reproduced

None.

## Not checked

- Logged-in or customer-specific flows.
- Orders, purchases, or other data-changing actions.
- Browsers other than Chromium.

The initial cookie-consent layer blocked interaction with the search. The tester made their own cookie choice in the browser; no preference was changed by the explorer.

## Suggestions for regression tests

No regression-test suggestions: no reproducible issue was found.

Confidence: 8
