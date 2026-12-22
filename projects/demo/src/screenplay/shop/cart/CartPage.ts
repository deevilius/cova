import { By, PageElement, PageElements, Text } from '@serenity-js/web';

/** Cart page ("Your Cart"). */
export const CartPage = {
  itemNames: () =>
    Text.ofAll(
      PageElements.located(By.css('[data-test="cart-list"] [data-test="inventory-item-name"]')).describedAs(
        'names of the items in the cart',
      ),
    ),
  checkoutButton: () => PageElement.located(By.css('[data-test="checkout"]')).describedAs('checkout button'),
};
