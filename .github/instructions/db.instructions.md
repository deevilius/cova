---
applyTo: 'projects/**/spec/db/**/*.ts'
description: 'How to write Voight Oracle database tests'
---

# Database specs

Reference: `projects/example/spec/db/orders.spec.ts`, guide `docs/guide/database.md`.

- `ExecuteQuery.of(sql, binds)` and `QueryResult.valueOf('COLUMN')` / `QueryResult.rowCount()`.
- Always bind variables (`:reference`) – never build SQL with string concatenation.
- Writes only inside `InTransaction.perform(...)` (rolled back) or with cleanup, and tag the test `@destructive`.
- Skip when no database is configured: `test.skip(({ env }) => databaseUnavailable(env) !== undefined, '…')`.
- Read-only production databases (`readOnly: true`) reject writes – never work around it.
