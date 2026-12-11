import { describe, it } from '@comdirect-qa/voight-core';
import { Tags } from '@comdirect-qa/voight-comdirect';

/**
 * Order flows place orders and therefore are @destructive: they never run in production.
 * TODO(work PC): implement with the login page of src/screenplay/login and a test securities account.
 */
describe('Protrader: orders', () => {
  it.fixme(
    'places and cancels a limit order',
    { tag: [Tags.regression, Tags.destructive] },
    async ({ actor }) => {
      await actor.attemptsTo();
    },
  );
});
