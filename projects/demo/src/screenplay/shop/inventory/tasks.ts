import { Task, Wait } from '@serenity-js/core';
import { Click, isVisible } from '@serenity-js/web';

import { CartPage } from '../cart/CartPage';
import { InventoryPage } from './InventoryPage';

/** Adds the given products to the cart from the product list. */
export const AddToCart = (...names: string[]) =>
  Task.where(
    `#actor adds ${names.join(', ')} to the cart`,
    ...names.map((name) => Click.on(InventoryPage.addToCartButtonOf(name))),
  );

/** Opens the cart via the cart icon in the header and waits until the cart page is shown. */
export const OpenCart = () =>
  Task.where(
    '#actor opens the cart',
    Click.on(InventoryPage.cartLink()),
    Wait.until(CartPage.checkoutButton(), isVisible()),
  );
