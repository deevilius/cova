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
 * Executes INSERT/UPDATE/DELETE/MERGE, DDL or a PL/SQL block.
 * Committed immediately, unless performed within {@link InTransaction}.
 * Rejected on databases configured as `readOnly`.
 */
export class ExecuteStatement {
  static of(sql: Answerable<string>, binds: Answerable<OracleBinds> = {}): ExecuteStatementOn {
    return new ExecuteStatementOn(sql, binds);
  }
}

export class ExecuteStatementOn extends Interaction {
  constructor(
    private readonly sql: Answerable<string>,
    private readonly binds: Answerable<OracleBinds>,
    private readonly alias: string = DEFAULT_DATABASE_ALIAS,
  ) {
    super(d`#actor executes SQL statement ${sql} on database ${alias}`);
  }

  on(alias: string): Interaction {
    return new ExecuteStatementOn(this.sql, this.binds, alias);
  }

  async performAs(actor: UsesAbilities & AnswersQuestions): Promise<void> {
    const sql = await actor.answer(this.sql);
    const binds = await actor.answer(this.binds);
    const result = await QueryOracleDatabase.as(actor).execute(sql, binds, this.alias);
    reportStatement(actor as unknown as CollectsArtifacts, binds, result);
  }
}
