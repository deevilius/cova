import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it, testCase } from '@comdirect-qa/cova-core';

import { CartPage } from '../../src/screenplay/cart';
import { AddToCart, InventoryPage, OpenCart } from '../../src/screenplay/inventory';
import { LogInAs } from '../../src/screenplay/login';

describe('Cart', () => {
  it(
    'lets a customer add products to the cart',
    { tag: ['@smoke'], annotation: [testCase('SAUCE-TC-0003')] },
    async ({ actor }) => {
      await actor.attemptsTo(
        LogInAs('customer'),
        AddToCart('Sauce Labs Backpack', 'Sauce Labs Bike Light'),
        Ensure.that(InventoryPage.cartBadge(), equals('2')),
        OpenCart(),
        Ensure.that(CartPage.itemNames(), equals(['Sauce Labs Backpack', 'Sauce Labs Bike Light'])),
      );
    },
  );
});
