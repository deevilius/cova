# Oracle database

The `QueryOracleDatabase` ability lets actors run SQL against one or more Oracle databases of the environment.
It uses [node-oracledb](https://node-oracledb.readthedocs.io/) in Thin mode – no Oracle Instant Client needed.

## Installation

`oracledb` is an optional dependency of `@comdirect-qa/cova-core`: projects that never query a database don't need
it. The comdirect projects get it through `@comdirect-qa/cova-comdirect`; any other project adds it itself:

```sh
npm install oracledb -w projects/<project>
```

Without it, the first query fails with a message that says exactly this. The database building blocks can be
imported from `@comdirect-qa/cova-core` or, to make the dependency visible, from `@comdirect-qa/cova-core/oracle`.

## Configuration

```ts
defineEnvironment({
  name: 'staging',
  // …
  databases: {
    main: {
      connectString: secret('STAGING_DB_CONNECT_STRING'), // host:port/service or TNS alias
      user: 'app_test',
      password: secret('STAGING_DB_PASSWORD'),
      poolMax: 8,
    },
    reporting: {
      connectString: 'reporting-db:1521/REPORTS',
      user: 'reader',
      password: secret('REPORTING_DB_PASSWORD'),
      readOnly: true,
    },
  },
});
```

| Option                | Default | Description                                                                                                                  |
| --------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `poolMin` / `poolMax` | 0 / 4   | connection pool size per Playwright worker                                                                                   |
| `readOnly`            | `false` | only `SELECT`/`WITH` (no `FOR UPDATE`, no PL/SQL in `WITH`), `SET TRANSACTION READ ONLY`, no commits – use it for production |
| `callTimeout`         | 30000   | statement timeout in ms                                                                                                      |

## Queries and statements

```ts
import { Ensure, equals } from '@serenity-js/assertions';
import { ExecuteQuery, ExecuteStatement, InTransaction, QueryResult } from '@comdirect-qa/cova-core';

await actor.attemptsTo(
  ExecuteQuery.of('SELECT status FROM orders WHERE reference = :ref', { ref }),
  Ensure.that(QueryResult.valueOf('STATUS'), equals('SHIPPED')),

  ExecuteQuery.of('SELECT * FROM daily_report').on('reporting'), // another database
  Ensure.that(QueryResult.rowCount('reporting'), equals(1)),
);
```

Always use bind variables (`:ref`) instead of string concatenation. Oracle returns unquoted column names in upper case.

| Question                                    | Returns                   |
| ------------------------------------------- | ------------------------- |
| `QueryResult.rows()`                        | all rows as objects       |
| `QueryResult.firstRow()`                    | the first row             |
| `QueryResult.valueOf('COL')`                | a column of the first row |
| `QueryResult.column('COL')`                 | a column of all rows      |
| `QueryResult.rowCount()` / `rowsAffected()` | counts                    |

## Transactions

`InTransaction` runs activities in one transaction and **rolls it back** afterwards – test data never leaks into
the shared database:

```ts
await actor.attemptsTo(
  InTransaction.perform(
    ExecuteStatement.of('INSERT INTO orders (reference, amount) VALUES (:ref, :amount)', { ref, amount: 42 }),
    ExecuteQuery.of('SELECT amount FROM orders WHERE reference = :ref', { ref }),
    Ensure.that(QueryResult.valueOf('AMOUNT'), equals(42)),
  ),
);
```

Use `.andCommit()` to commit instead, and `InTransaction.on('alias')` for other databases. Outside a transaction,
`ExecuteStatement` commits immediately.

## Reports

Every statement is attached to the report: SQL, bind variables (values of binds named like `password`, `pin`, `tan`, `token`,
`secret` or `key` are masked), duration and the first 20 rows.

## Skipping when no database is available

```ts
import { databaseUnavailable, test } from '@comdirect-qa/cova-core';

test.skip(({ env }) => databaseUnavailable(env) !== undefined, 'Oracle database not available');
```

## Local database

For local experiments, run Oracle Database Free in a container and point a `local` environment at it:

```sh
docker run -d --name cova-oracle -p 1521:1521 -e ORACLE_PASSWORD=<sys password> \
  -e APP_USER=cova -e APP_USER_PASSWORD=<password> gvenzl/oracle-free:23-slim-faststart
echo LOCAL_DB_PASSWORD=<password> > .env.local   # databases.main: localhost:1521/FREEPDB1, user cova
npx cova run -- spec/db
```
