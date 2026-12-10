import { Question, type QuestionAdapter } from '@serenity-js/core';

import { QueryOracleDatabase } from './QueryOracleDatabase';

/** A row of a query result, keyed by (upper-case) column name. */
export type QueryResultRow = Record<string, unknown>;

/**
 * Questions about the result of the most recent {@link ExecuteQuery} / {@link ExecuteStatement}.
 * Pass an alias to read the last result of a specific database.
 */
export class QueryResult {
  static rows(alias?: string): QuestionAdapter<QueryResultRow[]> {
    return Question.about(
      `the rows returned by the last SQL statement${on(alias)}`,
      (actor) => QueryOracleDatabase.as(actor).lastResult(alias).rows,
    );
  }

  static firstRow(alias?: string): QuestionAdapter<QueryResultRow> {
    return Question.about(`the first row returned by the last SQL statement${on(alias)}`, (actor) => {
      const [first] = QueryOracleDatabase.as(actor).lastResult(alias).rows;
      if (!first) {
        throw new Error('The last SQL statement returned no rows');
      }
      return first;
    });
  }

  static rowCount(alias?: string): QuestionAdapter<number> {
    return Question.about(
      `the number of rows returned by the last SQL statement${on(alias)}`,
      (actor) => QueryOracleDatabase.as(actor).lastResult(alias).rows.length,
    );
  }

  static rowsAffected(alias?: string): QuestionAdapter<number> {
    return Question.about(
      `the number of rows affected by the last SQL statement${on(alias)}`,
      (actor) => QueryOracleDatabase.as(actor).lastResult(alias).rowsAffected,
    );
  }

  /** Value of a column in the first row. Oracle returns unquoted column names in UPPER CASE. */
  static valueOf<T = unknown>(column: string, alias?: string): QuestionAdapter<T> {
    return Question.about(`the value of ${column} in the last SQL result${on(alias)}`, (actor) => {
      const [first] = QueryOracleDatabase.as(actor).lastResult(alias).rows;
      if (!first) {
        throw new Error(`Can't read column ${column}: the last SQL statement returned no rows`);
      }
      if (!(column in first)) {
        throw new Error(`Column ${column} not found. Available columns: ${Object.keys(first).join(', ')}`);
      }
      return first[column] as T;
    }) as QuestionAdapter<T>;
  }

  /** All values of a column. */
  static column<T = unknown>(column: string, alias?: string): QuestionAdapter<T[]> {
    return Question.about(`the values of ${column} in the last SQL result${on(alias)}`, (actor) =>
      QueryOracleDatabase.as(actor)
        .lastResult(alias)
        .rows.map((row) => row[column] as T),
    ) as QuestionAdapter<T[]>;
  }
}

function on(alias?: string): string {
  return alias ? ` on database ${alias}` : '';
}
