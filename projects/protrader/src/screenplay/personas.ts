import { Customers, definePersonas } from '@comdirect-qa/cova-comdirect';

/**
 * The customers of the Protrader tests. Each persona is a Serenity/JS actor: `actorCalled('Paul')` gets a matching
 * test customer the first time Paul needs one. Database steps are done by `actorCalled(TestDataManager)`, never by a persona.
 */
export const personas = definePersonas({
  /** Trades securities: customer with a securities account. */
  Paul: Customers.investor(),
});
