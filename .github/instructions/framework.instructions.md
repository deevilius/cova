---
applyTo: 'packages/**'
description: 'Rules for changes to the Voight framework packages'
---

# Framework packages

Changes here affect every test project. Prefer a project-level solution when one is enough.

- Public building blocks are exported from the package `src/index.ts` and documented with TSDoc (they appear in the
  API reference).
- Every change needs unit tests (vitest, `npm run test:unit`) and a changeset (`npm run changeset`).
- Keep the public API backwards compatible; breaking changes need a major changeset and a note in the guide.
- Update `docs/guide/` when behaviour changes.
- Verify: `npm run build && npm run typecheck && npm run lint && npm run test:unit`, then `npm test` (example project).
