import { Question, Task, Wait } from '@serenity-js/core';
import { Click, isVisible } from '@serenity-js/web';
import { AddCookie, Environment, NavigateTo, SetLocalStorageItem } from '@comdirect-qa/cova-core';

import { CartPage } from './CartPage';

/** Starts the checkout from the cart page. */
export const StartCheckout = () =>
  Task.where('#actor starts the checkout', Click.on(CartPage.checkoutButton()));

/**
 * Ids under which saucedemo keeps its products in the browser storage. Source: the shop's public JavaScript
 * (`getCartContents()` reads the local storage item `cart-contents`, a JSON list of these ids).
 */
const PRODUCT_IDS: Record<string, number> = {
  'Sauce Labs Bike Light': 0,
  'Sauce Labs Bolt T-Shirt': 1,
  'Sauce Labs Onesie': 2,
  'Test.allTheThings() T-Shirt (Red)': 3,
  'Sauce Labs Backpack': 4,
  'Sauce Labs Fleece Jacket': 5,
};

function productIdOf(name: string): number {
  const id = PRODUCT_IDS[name];
  if (id === undefined) {
    throw new Error(`Unknown product "${name}". Known products: ${Object.keys(PRODUCT_IDS).join(', ')}`);
  }
  return id;
}

/**
 * Hybrid set-up: logs in and fills the cart through the browser storage instead of the UI, then opens the cart.
 * saucedemo keeps the login in the cookie `session-username` (the user name) and the cart in the local storage
 * item `cart-contents`, so no login form and no product list is needed.
 */
export const OpenCartPreparedWith = (role: string, ...products: string[]) =>
  Task.where(
    `#actor opens a cart prepared with ${products.join(', ')} as ${role}`,
    NavigateTo.homePage(),
    AddCookie.with(Question.fromObject({ name: 'session-username', value: Environment.username(role) })),
    SetLocalStorageItem.called('cart-contents').to(products.map(productIdOf)),
    NavigateTo.path('/cart.html'),
    Wait.until(CartPage.checkoutButton(), isVisible()),
  );
