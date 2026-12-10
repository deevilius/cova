import {
  type Answerable,
  type AnswersQuestions,
  type CollectsArtifacts,
  d,
  Interaction,
  type UsesAbilities,
} from '@serenity-js/core';

import type { OracleBinds } from './OracleDriver';
import { DEFAULT_DATABASE_ALIAS, QueryOracleDatabase } from './QueryOracleDatabase';
import { reportStatement } from './reporting';

/**
 * Executes a SELECT statement. The result is available via {@link QueryResult} afterwards.
 *
 * Always use bind variables instead of string concatenation.
 *
 * @example
 * actor.attemptsTo(
 *   ExecuteQuery.of('SELECT status FROM orders WHERE id = :id', { id: orderId }),
 *   Ensure.that(QueryResult.valueOf('STATUS'), equals('SHIPPED')),
 * )
 */
export class ExecuteQuery {
  static of(sql: Answerable<string>, binds: Answerable<OracleBinds> = {}): ExecuteQueryOn {
    return new ExecuteQueryOn(sql, binds);
  }
}

export class ExecuteQueryOn extends Interaction {
  constructor(
    private readonly sql: Answerable<string>,
    private readonly binds: Answerable<OracleBinds>,
    private readonly alias: string = DEFAULT_DATABASE_ALIAS,
  ) {
    super(d`#actor executes SQL query ${sql} on database ${alias}`);
  }

  /** Runs the query against another configured database alias. */
  on(alias: string): Interaction {
    return new ExecuteQueryOn(this.sql, this.binds, alias);
  }

  async performAs(actor: UsesAbilities & AnswersQuestions): Promise<void> {
    const sql = await actor.answer(this.sql);
    const binds = await actor.answer(this.binds);
    const result = await QueryOracleDatabase.as(actor).query(sql, binds, this.alias);
    reportStatement(actor as unknown as CollectsArtifacts, binds, result);
  }
}
