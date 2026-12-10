import { type Activity, type PerformsActivities, Task, type UsesAbilities } from '@serenity-js/core';

import { DEFAULT_DATABASE_ALIAS, QueryOracleDatabase } from './QueryOracleDatabase';

/**
 * Performs activities within a single database transaction which is **rolled back** afterwards
 * (default) or committed. Ideal for isolated test data: nothing leaks into the shared database.
 *
 * @example
 * actor.attemptsTo(
 *   InTransaction.perform(
 *     ExecuteStatement.of('INSERT INTO customers (id, name) VALUES (:id, :name)', { id, name }),
 *     ExecuteQuery.of('SELECT COUNT(*) AS CNT FROM customers WHERE id = :id', { id }),
 *     Ensure.that(QueryResult.valueOf('CNT'), equals(1)),
 *   ),
 * )
 */
export class InTransaction extends Task {
  static perform(...activities: Activity[]): InTransaction {
    return new InTransaction(DEFAULT_DATABASE_ALIAS, activities, 'rollback');
  }

  static on(alias: string) {
    return {
      perform: (...activities: Activity[]): InTransaction => new InTransaction(alias, activities, 'rollback'),
    };
  }

  /** Commits instead of rolling back. */
  andCommit(): InTransaction {
    return new InTransaction(this.alias, this.activities, 'commit');
  }

  protected constructor(
    private readonly alias: string,
    private readonly activities: Activity[],
    private readonly outcome: 'rollback' | 'commit',
  ) {
    super(
      `#actor performs ${activities.length} activities in a transaction on database ${alias} (${outcome})`,
    );
  }

  async performAs(actor: PerformsActivities): Promise<void> {
    const database = QueryOracleDatabase.as(actor as unknown as UsesAbilities);

    await database.beginTransaction(this.alias);
    try {
      await actor.attemptsTo(...this.activities);
    } catch (error) {
      await database.rollback(this.alias);
      throw error;
    }

    if (this.outcome === 'commit') {
      await database.commit(this.alias);
    } else {
      await database.rollback(this.alias);
    }
  }
}
