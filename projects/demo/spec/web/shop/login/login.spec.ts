import { Ensure, equals, includes } from '@serenity-js/assertions';
import { describe, it, testCase } from '@comdirect-qa/cova-core';

import { InventoryPage } from '../../../../src/screenplay/shop/inventory';
import { LoginPage, LogInAs } from '../../../../src/screenplay/shop/login';

describe('Login', () => {
  it(
    'lets a customer log in and see the products',
    { tag: ['@smoke'], annotation: [testCase('SAUCE-TC-0001')] },
    async ({ actor }) => {
      await actor.attemptsTo(LogInAs('customer'), Ensure.that(InventoryPage.title(), equals('Products')));
    },
  );

  it(
    'rejects a locked-out user with a clear message',
    { tag: ['@regression'], annotation: [testCase('SAUCE-TC-0002')] },
    async ({ actor }) => {
      await actor.attemptsTo(
        LogInAs('lockedOut'),
        Ensure.that(LoginPage.errorMessage(), includes('this user has been locked out')),
      );
    },
  );
});
