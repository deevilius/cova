import { Tags } from '@comdirect-qa/cova-comdirect';
import { NavigateTo } from '@comdirect-qa/cova-core';

import { LogInToProtrader } from '../../../../src/screenplay/login/LogInToProtrader';
import { describe, it } from '../../../../src/test';

/**
 * Order flows place orders and therefore are @destructive: they never run in production, and Paul gets a test
 * customer of his own for the test.
 * TODO(work PC): finish once the selectors of the login page and the order mask are known.
 */
describe('Protrader: orders', () => {
  it.fixme(
    'places and cancels a limit order',
    { tag: [Tags.regression, Tags.destructive] },
    async ({ actorCalled }) => {
      await actorCalled('Paul').attemptsTo(NavigateTo.homePage(), LogInToProtrader());
    },
  );
});
