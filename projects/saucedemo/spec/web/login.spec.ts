import { Ensure, equals, includes } from '@serenity-js/assertions';
import { describe, it } from '@comdirect-qa/voight-core';

import { InventoryPage } from '../../src/screenplay/inventory';
import { LoginPage, LogInAs } from '../../src/screenplay/login';

describe('Login', () => {
  it('lets a customer log in and see the products', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(LogInAs('customer'), Ensure.that(InventoryPage.title(), equals('Products')));
  });

  it('rejects a locked-out user with a clear message', { tag: ['@regression'] }, async ({ actor }) => {
    await actor.attemptsTo(
      LogInAs('lockedOut'),
      Ensure.that(LoginPage.errorMessage(), includes('this user has been locked out')),
    );
  });
});
