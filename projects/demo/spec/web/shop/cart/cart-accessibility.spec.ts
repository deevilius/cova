import { describe, EnsureAccessible, it } from '@comdirect-qa/cova-core';

import { AddToCart, OpenCart } from '../../../../src/screenplay/shop/inventory';
import { LogInAs } from '../../../../src/screenplay/shop/login';

describe('Cart accessibility', () => {
  it(
    'has no serious accessibility violations when the cart is empty',
    { tag: ['@a11y'] },
    async ({ actor }) => {
      await actor.attemptsTo(
        LogInAs('customer'),
        OpenCart(),
        EnsureAccessible.page({ minImpact: 'serious' }),
      );
    },
  );

  it(
    'has no serious accessibility violations when the cart contains a product',
    { tag: ['@a11y'] },
    async ({ actor }) => {
      await actor.attemptsTo(
        LogInAs('customer'),
        AddToCart('Sauce Labs Backpack'),
        OpenCart(),
        EnsureAccessible.page({ minImpact: 'serious' }),
      );
    },
  );
});
