import { Task } from '@serenity-js/core';
import { Click } from '@serenity-js/web';

import { CartPage } from './CartPage';

/** Starts the checkout from the cart page. */
export const StartCheckout = () =>
  Task.where('#actor starts the checkout', Click.on(CartPage.checkoutButton()));
