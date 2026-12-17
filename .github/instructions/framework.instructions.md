---
applyTo: 'packages/**'
description: 'Rules for changes to the COVA framework packages'
---

# Framework packages

Changes here affect every test project. Prefer a project-level solution when one is enough.

Only the `cova-framework` agent changes files here. Any other agent or mode: do not edit, tell the user to switch to
**cova-framework** in the agent drop-down.

- Public building blocks are exported from the package `src/index.ts` and documented with TSDoc (they appear in the
  API reference).
- Every change needs unit tests (vitest, `npm run test:unit`) and a conventional commit message (`feat(core): …`,
  `fix(cli): …`) – versions and the changelog are generated from it (`npm run release`).
- Keep the public API backwards compatible; breaking changes need `!` after the type (`feat(core)!: …`)
  or a `BREAKING CHANGE:` footer, and a note in the guide.
- Update `docs/guide/` when behaviour changes.
- Verify: `npm run verify` (lint, format check, build, typecheck, unit tests with coverage), then `npm test` (saucedemo
  project).
