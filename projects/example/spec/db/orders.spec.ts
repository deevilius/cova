import { Ensure, equals, isGreaterThan } from '@serenity-js/assertions';
import {
  databaseUnavailable,
  describe,
  ExecuteQuery,
  ExecuteStatement,
  InTransaction,
  it,
  QueryResult,
  test,
  testData,
  uniqueId,
} from '@comdirect-qa/tyrell-core';

/**
 * Oracle DB examples. Start a local database with `docker compose up -d oracle` (see README),
 * then run `TEST_ENV=local npx playwright test spec/db`.
 */
describe('Orders database', () => {
  test.skip(
    ({ env }) => databaseUnavailable(env) !== undefined,
    'Oracle database not available in this environment',
  );

  it('is reachable', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      ExecuteQuery.of(`SELECT 1 AS ALIVE FROM dual`),
      Ensure.that(QueryResult.valueOf('ALIVE'), equals(1)),
    );
  });

  it(
    'stores orders – without leaving test data behind',
    { tag: ['@regression', '@destructive'] },
    async ({ actor }) => {
      const order = {
        reference: uniqueId('order'),
        customer: testData.person.fullName(),
        amount: testData.number.int({ min: 1, max: 999 }),
      };

      await actor.attemptsTo(
        InTransaction.perform(
          ExecuteStatement.of(
            `INSERT INTO orders (reference, customer, amount, status) VALUES (:reference, :customer, :amount, 'NEW')`,
            order,
          ),
          ExecuteQuery.of(`SELECT customer, amount, status FROM orders WHERE reference = :reference`, {
            reference: order.reference,
          }),
          Ensure.that(QueryResult.valueOf('CUSTOMER'), equals(order.customer)),
          Ensure.that(QueryResult.valueOf('STATUS'), equals('NEW')),
        ),

        // the transaction was rolled back
        ExecuteQuery.of(`SELECT COUNT(*) AS CNT FROM orders WHERE reference = :reference`, {
          reference: order.reference,
        }),
        Ensure.that(QueryResult.valueOf('CNT'), equals(0)),
      );
    },
  );

  it('reports orders by status', { tag: ['@regression'] }, async ({ actor }) => {
    await actor.attemptsTo(
      ExecuteQuery.of(`SELECT status, COUNT(*) AS CNT FROM orders GROUP BY status ORDER BY status`),
      Ensure.that(QueryResult.rowCount(), isGreaterThan(0)),
    );
  });
});
