import { describe, EnsureAccessible, it } from '@comdirect-qa/cova-core';

import { AddToCart } from '../../../../src/screenplay/shop/inventory';
import { LogInAs } from '../../../../src/screenplay/shop/login';

describe('Product overview accessibility', () => {
  it('lets a customer view an accessible product overview', { tag: ['@a11y'] }, async ({ actor }) => {
    await actor.attemptsTo(LogInAs('customer'), EnsureAccessible.page({ minImpact: 'serious' }));
  });

  it(
    'lets a customer view an accessible overview with an item in cart',
    { tag: ['@a11y'] },
    async ({ actor }) => {
      await actor.attemptsTo(
        LogInAs('customer'),
        AddToCart('Sauce Labs Backpack'),
        EnsureAccessible.page({ minImpact: 'serious' }),
      );
    },
  );
});
