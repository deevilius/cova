---
applyTo: 'projects/**/environments/**/*.ts'
description: 'How to define COVA environments'
---

# Environments

One file per environment, `export default defineEnvironment({...})`; `environments/index.ts` exports the list, the
first entry is the default. New environment: `npx cova new stage <name> --base-url <url> -p <project>`.
Reference: `projects/saucedemo/environments/*.ts`, `projects/protrader/environments/*.ts` (comdirect stages), guide:
`docs/guide/environments.md`.

- `ai` (required): `'auto'` for local/dev/feat/test, `'ask'` for int/abn and other shared stages, `'blocked'` for
  production. Never loosen it – changing `ai` is for a person, not for an AI agent.
- `baseUrl` (UI) and `apiUrl` (API) – paths in tests are relative to them.
- `credentials.<role>: { username, password }` – the role name is what tests use (`LogIn.as('customer')`).
- Passwords, tokens, connect strings: **always** `secret('<ENV>_<ROLE>_PASSWORD')`. The value lives in the
  git-ignored `.env.<env>`; document the variable name (not the value) in `.env.example`.
- Only for public demo applications: `plaintext('value', { reason: 'publicly documented demo credentials' })`.
  `npx cova doctor` lists every plaintext value.
- Production environments: `production: true`, `onlyTags: ['@smoke']` or `['@prod-safe']`,
  `excludeTags: ['@destructive']`.
- Optional: `timeouts`, `retries`, `features`, `variables`, `accessibility`, `databases`, `headers`.
- After a change: `npx cova doctor -p <project> --stage <name>`.
