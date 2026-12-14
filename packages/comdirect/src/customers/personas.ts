import type { CustomerCriteria } from './model';

/**
 * Name of the special actor who handles test data: finds, creates and reserves customers through the test data
 * procedures, and runs any other database preparation or check. It is the **only** actor with database access;
 * customers (personas) never touch the database.
 *
 * @example
 * await actorCalled(Testdaten).attemptsTo(ExecuteQuery.of('SELECT …', { no: Customer.of('Paul').number() }))
 */
export const Testdaten = 'Testdaten';

/** Personas of a project: actor name → the customer this actor is. */
export type Personas = Readonly<Record<string, CustomerCriteria>>;

/**
 * Declares the personas of a project. Every persona is a customer: `actorCalled('Paul')` gets a test customer
 * matching Paul's criteria the first time Paul needs one.
 *
 * @example
 * export const personas = definePersonas({
 *   Kim: Customers.kunde(),
 *   Paul: Customers.depotkunde().with({ products: ['kreditkarte'] }),
 * });
 */
export function definePersonas<T extends Record<string, CustomerCriteria>>(personas: T): Readonly<T> {
  for (const name of Object.keys(personas)) {
    if (name.trim() === '' || name !== name.trim()) {
      throw new Error(`Invalid persona name "${name}"`);
    }
    if (name === Testdaten) {
      throw new Error(
        `"${Testdaten}" is the special actor for test data and can't be a customer – choose another persona name`,
      );
    }
  }
  return Object.freeze({ ...personas });
}
