---
'@comdirect-qa/voight-core': minor
'@comdirect-qa/voight-comdirect': minor
'@comdirect-qa/voight-cli': minor
---

Security hardening:

- **Breaking:** passwords (`credentials.*.password`, `databases.*.password`) must be `secret(…)`. Values that are
  public anyway are declared with `plaintext(value, { reason })`; `voight doctor` warns about them and the report
  redacts them.
- New environment option `production: true`: requires `onlyTags` and makes all databases read-only.
  `comdirectEnvironment({ stage: 'prod' })` sets it.
- Read-only databases reject `SELECT … FOR UPDATE` and PL/SQL in the `WITH` clause and run in
  `SET TRANSACTION READ ONLY` transactions.
- The Serenity/JS report also redacts bearer/basic credentials, JSON Web Tokens and sensitive URL parameters
  anywhere in text, multiple `Set-Cookie` headers, step descriptions and error messages. `AddCookie` no longer shows the
  cookie in its description. SQL bind masking uses the same sensitive keys as the report (now also PINs and TANs).
