import { equals } from '@serenity-js/assertions';
import { By, PageElement, PageElements, Text } from '@serenity-js/web';

/** Product list ("Products") shown after the login. */
export const InventoryPage = {
  title: () => Text.of(PageElement.located(By.css('[data-test="title"]')).describedAs('page title')),
  footerCopyright: () =>
    Text.of(PageElement.located(By.css('[data-test="footer-copy"]')).describedAs('footer copyright text')),
  products: () => PageElements.located(By.css('[data-test="inventory-item"]')).describedAs('products'),
  productNames: () =>
    Text.ofAll(
      PageElements.located(By.css('[data-test="inventory-item-name"]')).describedAs('product names'),
    ),
  productCalled: (name: string) =>
    InventoryPage.products()
      .where(Text.of(PageElement.located(By.css('[data-test="inventory-item-name"]'))), equals(name))
      .first()
      .describedAs(`product "${name}"`),
  addToCartButtonOf: (name: string) =>
    PageElement.located(By.role('button', { name: 'Add to cart' }))
      .of(InventoryPage.productCalled(name))
      .describedAs(`"Add to cart" button of "${name}"`),
  cartBadge: () =>
    Text.of(PageElement.located(By.css('[data-test="shopping-cart-badge"]')).describedAs('cart badge')),
  cartLink: () => PageElement.located(By.css('[data-test="shopping-cart-link"]')).describedAs('cart link'),
};
