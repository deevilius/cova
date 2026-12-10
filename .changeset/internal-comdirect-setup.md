---
'@comdirect-qa/tyrell-core': minor
'@comdirect-qa/tyrell-comdirect': minor
'@comdirect-qa/tyrell-cli': minor
---

Internal use at comdirect: packages renamed to the `@comdirect-qa` scope and published to Nexus. New package
`@comdirect-qa/tyrell-comdirect` with stages, production guard rails, tags, test customer roles and banking test data.
Core: `onlyTags` allowlist per environment (also enforced against `--grep`) and redaction of passwords, PINs, TANs,
tokens, cookies and secrets in the Serenity/JS report. CLI: `tyrell doctor` reports placeholder addresses, and
`--setup` checks npm registry, proxy, CA certificates, browsers and Git remote.
