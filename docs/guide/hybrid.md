# Hybrid tests

Hybrid tests prepare state through the API or the browser storage – fast and reliable – and verify the result through
the UI, or the other way round. Since every actor has both abilities, this needs no extra set-up.

## Example: a prefilled cart

The spec only says what the customer sees; how the cart gets filled is hidden in a task. This test is real and runs in
`projects/demo`:

```ts
// projects/demo/spec/hybrid/shop/cart/prefilled-cart.spec.ts
it('shows the products a customer put into the cart earlier', { tag: ['@regression'] }, async ({ actor }) => {
  await actor.attemptsTo(
    OpenCartPreparedWith('customer', 'Sauce Labs Backpack', 'Sauce Labs Bike Light'),
    Ensure.that(CartPage.itemNames(), equals(['Sauce Labs Backpack', 'Sauce Labs Bike Light'])),
    Ensure.that(InventoryPage.cartBadge(), equals('2')),
  );
});
```

The shop keeps the login in the cookie `session-username` and the cart in the local storage item `cart-contents` (a
JSON list of product ids). The task writes both instead of clicking through the login form and the product list:

```ts
// projects/demo/src/screenplay/shop/cart/tasks.ts
export const OpenCartPreparedWith = (role: string, ...products: string[]) =>
  Task.where(
    `#actor opens a cart prepared with ${products.join(', ')} as ${role}`,
    NavigateTo.homePage(), // cookies and storage belong to a page, so open the shop first
    AddCookie.with(Question.fromObject({ name: 'session-username', value: Environment.username(role) })),
    SetLocalStorageItem.called('cart-contents').to(products.map(productIdOf)),
    NavigateTo.path('/cart.html'),
    Wait.until(CartPage.checkoutButton(), isVisible()),
  );
```

Where do names like `session-username` come from? Not from guessing: from the application's developers, its
documentation or its public JavaScript. `cova browser` deliberately cannot read or change cookies and storage.

## Building blocks

| Building block                              | Description                                                                |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| `SetLocalStorageItem.called(key).to(value)` | writes to the local storage of the current page (objects are JSON-encoded) |
| `AddCookie.with({ name, value, … })`        | adds a cookie to the browser, e.g. a session obtained via the API          |

Typical uses:

- log in via the API and hand the session cookie or token to the browser
- create test data via the API, check that the UI shows it
- perform an action in the UI, verify the result via the API or the [database](./database)

Hybrid specs live in `spec/hybrid/` and run in the browser projects.
