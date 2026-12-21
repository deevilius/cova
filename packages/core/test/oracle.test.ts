import { Ensure, equals } from '@serenity-js/assertions';
import { actorCalled, Cast, configure, Duration } from '@serenity-js/core';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import {
  ExecuteQuery,
  ExecuteStatement,
  InTransaction,
  loadOracledb,
  maskBinds,
  OracleDriverMissingError,
  type OracleConnectionLike,
  type OracleDriver,
  QueryOracleDatabase,
  QueryResult,
  ReadOnlyDatabaseError,
} from '../src/screenplay/database/oracle';

/** In-memory fake of the oracledb driver that records what happens. */
class FakeDriver implements OracleDriver {
  log: string[] = [];
  committed: string[] = [];
  pools = 0;

  async createPool() {
    this.pools++;
    return {
      getConnection: async (): Promise<OracleConnectionLike> => {
        const pending: string[] = [];
        return {
          execute: async (sql: string, binds: unknown, options: Record<string, unknown>) => {
            this.log.push(sql);
            if (/^\s*(select|with)/i.test(sql)) {
              return {
                rows: [
                  { ID: (binds as { id?: number }).id ?? 1, STATUS: 'SHIPPED' },
                  { ID: 2, STATUS: 'NEW' },
                ],
              };
            }
            pending.push(sql);
            if (options.autoCommit) {
              this.committed.push(...pending.splice(0));
            }
            return { rowsAffected: 1 };
          },
          commit: async () => {
            this.committed.push(...pending.splice(0));
          },
          rollback: async () => {
            pending.splice(0);
          },
          close: async () => undefined,
        };
      },
      close: async () => undefined,
    };
  }
}

const database = (readOnly = false) => ({
  connectString: 'localhost:1521/FREEPDB1',
  user: 'cova',
  password: 'secret',
  poolMin: 0,
  poolMax: 2,
  readOnly,
  callTimeout: 1000,
});

describe('QueryOracleDatabase', () => {
  // Serenity/JS caches actors by name outside of a test runner, so the driver is shared and reset per test
  const driver = new FakeDriver();

  beforeAll(() => {
    configure({
      actors: Cast.where((actor) =>
        actor.whoCan(QueryOracleDatabase.using({ main: database(), reporting: database(true) }, driver)),
      ),
      cueTimeout: Duration.ofSeconds(1),
    });
  });

  beforeEach(() => {
    driver.log.length = 0;
    driver.committed = [];
    driver.pools = 0;
  });

  afterEach(async () => {
    await QueryOracleDatabase.as(actorCalled('Dana')).discard();
  });

  it('queries a database and answers questions about the result', async () => {
    await actorCalled('Dana').attemptsTo(
      ExecuteQuery.of('SELECT id, status FROM orders WHERE id = :id', { id: 42 }),
      Ensure.that(QueryResult.rowCount(), equals(2)),
      Ensure.that(QueryResult.valueOf('STATUS'), equals('SHIPPED')),
      Ensure.that(QueryResult.valueOf<number>('ID'), equals(42)),
      Ensure.that(QueryResult.column('STATUS'), equals(['SHIPPED', 'NEW'])),
    );
    expect(driver.pools).toBe(1);
  });

  it('commits statements outside of transactions', async () => {
    await actorCalled('Dana').attemptsTo(
      ExecuteStatement.of('UPDATE orders SET status = :status', { status: 'X' }),
      Ensure.that(QueryResult.rowsAffected(), equals(1)),
    );
    expect(driver.committed).toEqual(['UPDATE orders SET status = :status']);
  });

  it('rolls back InTransaction by default', async () => {
    await actorCalled('Dana').attemptsTo(
      InTransaction.perform(
        ExecuteStatement.of('INSERT INTO orders VALUES (1)'),
        ExecuteQuery.of('SELECT * FROM orders'),
      ),
    );
    expect(driver.committed).toEqual([]);
    expect(driver.log).toEqual(['INSERT INTO orders VALUES (1)', 'SELECT * FROM orders']);
  });

  it('commits InTransaction on request', async () => {
    await actorCalled('Dana').attemptsTo(
      InTransaction.perform(ExecuteStatement.of('INSERT INTO orders VALUES (1)')).andCommit(),
    );
    expect(driver.committed).toEqual(['INSERT INTO orders VALUES (1)']);
  });

  it('protects read-only databases', async () => {
    await expect(
      actorCalled('Dana').attemptsTo(ExecuteStatement.of('DELETE FROM orders').on('reporting')),
    ).rejects.toThrowError(ReadOnlyDatabaseError);
    await expect(
      actorCalled('Dana').attemptsTo(ExecuteQuery.of('DROP TABLE orders').on('reporting')),
    ).rejects.toThrowError(ReadOnlyDatabaseError);

    await actorCalled('Dana').attemptsTo(
      ExecuteQuery.of('WITH x AS (SELECT 1 FROM dual) SELECT * FROM x').on('reporting'),
      Ensure.that(QueryResult.rowCount('reporting'), equals(2)),
    );
  });

  it('rejects statements on read-only databases that could lock or write rows', async () => {
    for (const sql of [
      'SELECT * FROM orders FOR UPDATE',
      'select id from orders where id = 1 for  update nowait',
      'WITH FUNCTION f RETURN NUMBER IS BEGIN RETURN 1; END; SELECT f FROM dual',
      '/* report */ DELETE FROM orders',
      '-- just a query\nUPDATE orders SET status = 1',
    ]) {
      await expect(actorCalled('Dana').attemptsTo(ExecuteQuery.of(sql).on('reporting'))).rejects.toThrowError(
        ReadOnlyDatabaseError,
      );
    }
  });

  it('accepts commented queries and runs read-only databases in read-only transactions', async () => {
    await actorCalled('Dana').attemptsTo(
      ExecuteQuery.of('/* status */ -- of all orders\n  SELECT status FROM orders').on('reporting'),
    );
    expect(driver.log).toEqual([
      'SET TRANSACTION READ ONLY',
      '/* status */ -- of all orders\n  SELECT status FROM orders',
    ]);
  });

  it('does not restrict transactions on writable databases', async () => {
    await actorCalled('Dana').attemptsTo(ExecuteQuery.of('SELECT 1 FROM dual'));
    expect(driver.log).toEqual(['SELECT 1 FROM dual']);
  });

  it('explains unknown aliases', async () => {
    await expect(
      actorCalled('Dana').attemptsTo(ExecuteQuery.of('SELECT 1 FROM dual').on('crm')),
    ).rejects.toThrow('Unknown database alias "crm". Available: main, reporting');
  });

  it('masks sensitive binds in reports', () => {
    expect(maskBinds({ id: 1, password: 'x', apiToken: 'y', p_pin: '1234', p_pwd: 'z' })).toEqual({
      id: 1,
      password: '***',
      apiToken: '***',
      p_pin: '***',
      p_pwd: '***',
    });
  });
});

describe('the Oracle driver', () => {
  it('is an optional dependency that says how to install it', () => {
    const missing = Object.assign(new Error("Cannot find module 'oracledb'"), { code: 'MODULE_NOT_FOUND' });
    expect(() =>
      loadOracledb(() => {
        throw missing;
      }),
    ).toThrow(OracleDriverMissingError);
    expect(() =>
      loadOracledb(() => {
        throw missing;
      }),
    ).toThrow(/npm install oracledb/);
  });

  it('passes on other failures and loads the installed driver', () => {
    expect(() =>
      loadOracledb(() => {
        throw new Error('broken binary');
      }),
    ).toThrow('broken binary');
    expect(typeof loadOracledb().createPool).toBe('function');
  });
});
