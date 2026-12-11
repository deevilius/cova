import { Ability, type Discardable } from '@serenity-js/core';

import type { OracleDriver, OracleBinds, OracleConnectionLike } from './OracleDriver';
import { OUT_FORMAT_OBJECT } from './OracleDriver';
import { type OracleDatabaseConfig, OraclePools } from './OraclePools';

export const DEFAULT_DATABASE_ALIAS = 'main';

export interface OracleQueryResult {
  readonly alias: string;
  readonly sql: string;
  readonly rows: Array<Record<string, unknown>>;
  readonly rowsAffected: number;
  readonly outBinds?: unknown;
  readonly durationMs: number;
}

export class ReadOnlyDatabaseError extends Error {
  constructor(alias: string, sql: string) {
    super(
      `Database "${alias}" is read-only in this environment; refusing to execute: ${sql.trim().slice(0, 120)}`,
    );
    this.name = 'ReadOnlyDatabaseError';
  }
}

const LEADING_COMMENTS = /^(?:\s*(?:--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/))*\s*/;

/**
 * Whether a statement may run on a read-only database: a plain SELECT or WITH query, without
 * row locks (`FOR UPDATE`) and without PL/SQL declared in the WITH clause (which could write data
 * via autonomous transactions). Databases are additionally switched to `SET TRANSACTION READ ONLY`.
 */
export function isReadOnlyStatement(sql: string): boolean {
  const statement = sql.replace(LEADING_COMMENTS, '');
  return (
    /^(select|with)\b/i.test(statement) &&
    !/^with\s+(function|procedure)\b/i.test(statement) &&
    !/\bfor\s+update\b/i.test(statement)
  );
}

/**
 * Serenity/JS Ability enabling an actor to query one or more Oracle databases.
 *
 * - Connection pools are created lazily on first use (node-oracledb Thin mode).
 * - Several databases can be configured; each is addressed by its alias (`main` by default).
 * - Databases configured as `readOnly` reject anything but SELECT/WITH statements.
 * - Open transactions are rolled back when the actor is dismissed.
 *
 * @example
 * actor.whoCan(QueryOracleDatabase.using({ main: { connectString, user, password } }))
 */
export class QueryOracleDatabase extends Ability implements Discardable {
  private readonly transactions = new Map<string, OracleConnectionLike>();
  private results: OracleQueryResult[] = [];

  /**
   * @param configs database configs keyed by alias
   * @param driver custom driver, e.g. a fake in unit tests
   */
  static using(configs: Record<string, OracleDatabaseConfig>, driver?: OracleDriver): QueryOracleDatabase {
    return new QueryOracleDatabase(new OraclePools(configs, driver), true);
  }

  /** Uses pools that are shared and owned by someone else, e.g. a Playwright worker fixture. */
  static sharing(pools: OraclePools): QueryOracleDatabase {
    return new QueryOracleDatabase(pools, false);
  }

  constructor(
    private readonly pools: OraclePools,
    private readonly ownsPools: boolean,
  ) {
    super();
  }

  aliases(): string[] {
    return this.pools.aliases();
  }

  isReadOnly(alias: string = DEFAULT_DATABASE_ALIAS): boolean {
    return this.pools.config(alias).readOnly;
  }

  /** Executes a SELECT statement and returns the rows as objects keyed by (upper-case) column names. */
  async query(
    sql: string,
    binds: OracleBinds = {},
    alias: string = DEFAULT_DATABASE_ALIAS,
  ): Promise<OracleQueryResult> {
    if (this.isReadOnly(alias) && !isReadOnlyStatement(sql)) {
      throw new ReadOnlyDatabaseError(alias, sql);
    }
    return this.run(sql, binds, alias, false);
  }

  /**
   * Executes a DML/DDL or PL/SQL statement. Outside a transaction it is committed immediately,
   * inside {@link beginTransaction} it is committed or rolled back together with the transaction.
   */
  async execute(
    sql: string,
    binds: OracleBinds = {},
    alias: string = DEFAULT_DATABASE_ALIAS,
  ): Promise<OracleQueryResult> {
    if (this.isReadOnly(alias)) {
      throw new ReadOnlyDatabaseError(alias, sql);
    }
    return this.run(sql, binds, alias, !this.transactions.has(alias));
  }

  async beginTransaction(alias: string = DEFAULT_DATABASE_ALIAS): Promise<void> {
    if (this.transactions.has(alias)) {
      throw new Error(`A transaction on database "${alias}" is already in progress`);
    }
    this.transactions.set(alias, await this.connect(alias));
  }

  async commit(alias: string = DEFAULT_DATABASE_ALIAS): Promise<void> {
    if (this.isReadOnly(alias)) {
      throw new ReadOnlyDatabaseError(alias, 'COMMIT');
    }
    await this.endTransaction(alias, (connection) => connection.commit());
  }

  async rollback(alias: string = DEFAULT_DATABASE_ALIAS): Promise<void> {
    await this.endTransaction(alias, (connection) => connection.rollback());
  }

  inTransaction(alias: string = DEFAULT_DATABASE_ALIAS): boolean {
    return this.transactions.has(alias);
  }

  /** The result of the most recent statement (optionally on a given database). */
  lastResult(alias?: string): OracleQueryResult {
    const result = [...this.results]
      .reverse()
      .find((candidate) => alias === undefined || candidate.alias === alias);
    if (!result) {
      throw new Error(
        alias === undefined
          ? 'No database statement has been executed yet'
          : `No statement has been executed on database "${alias}" yet`,
      );
    }
    return result;
  }

  async discard(): Promise<void> {
    const aliases = [...this.transactions.keys()];
    await Promise.allSettled(aliases.map((alias) => this.rollback(alias)));
    this.results = [];
    if (this.ownsPools) {
      await this.pools.close();
    }
  }

  private async run(
    sql: string,
    binds: OracleBinds,
    alias: string,
    autoCommit: boolean,
  ): Promise<OracleQueryResult> {
    const transaction = this.transactions.get(alias);
    const connection = transaction ?? (await this.connect(alias));
    const started = Date.now();

    try {
      const result = await connection.execute(sql, binds, { outFormat: OUT_FORMAT_OBJECT, autoCommit });
      const queryResult: OracleQueryResult = {
        alias,
        sql,
        rows: result.rows ?? [],
        rowsAffected: result.rowsAffected ?? 0,
        outBinds: result.outBinds,
        durationMs: Date.now() - started,
      };
      this.results.push(queryResult);
      return queryResult;
    } finally {
      if (!transaction) {
        await connection.close();
      }
    }
  }

  private async connect(alias: string): Promise<OracleConnectionLike> {
    const config = this.pools.config(alias);
    const connection = await (await this.pools.pool(alias)).getConnection();
    connection.callTimeout = config.callTimeout;
    if (config.readOnly) {
      // enforced by the database as well: no DML, no row locks – whatever the statement check lets through
      try {
        await connection.execute('SET TRANSACTION READ ONLY', [], {});
      } catch (error) {
        await connection.close();
        throw error;
      }
    }
    return connection;
  }

  private async endTransaction(
    alias: string,
    end: (connection: OracleConnectionLike) => Promise<void>,
  ): Promise<void> {
    const connection = this.transactions.get(alias);
    if (!connection) {
      throw new Error(`No transaction in progress on database "${alias}"`);
    }
    this.transactions.delete(alias);
    try {
      await end(connection);
    } finally {
      await connection.close();
    }
  }
}
