import { Ensure, equals } from '@serenity-js/assertions';
import { describe, it } from '@comdirect-qa/cova-core';

import { CartPage, OpenCartPreparedWith } from '../../../../src/screenplay/shop/cart';
import { InventoryPage } from '../../../../src/screenplay/shop/inventory';

describe('Prefilled cart', () => {
  it(
    'shows the products a customer put into the cart earlier',
    { tag: ['@regression'] },
    async ({ actor }) => {
      await actor.attemptsTo(
        OpenCartPreparedWith('customer', 'Sauce Labs Backpack', 'Sauce Labs Bike Light'),
        Ensure.that(CartPage.itemNames(), equals(['Sauce Labs Backpack', 'Sauce Labs Bike Light'])),
        Ensure.that(InventoryPage.cartBadge(), equals('2')),
      );
    },
  );
});
