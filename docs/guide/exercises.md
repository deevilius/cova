# Exercises

Small tasks to practise COVA on the reference projects, with a solution to compare at the end of each. They fit
[Your first week](./learning-path): exercises 1–4 belong to day 3, 5 and 6 to day 4.

These exercises are about writing tests. To practise COVA Studio – from a ticket to its published and automated cases –
see the [practice mode](./practice#exercises).

**How to work:**

- Work on a branch of your own and delete your practice files afterwards – the solutions are not part of the
  repository on purpose.
- Find selectors on the real page with `cova browser` or `cova record`, never by guessing (see
  [AI assistant › Exploring the application](./ai-assistant#exploring-the-application-with-cova-browser)).
- Reuse what exists before you write something new: `LogInAs`, `AddToCart`, `OpenCart`, `StartCheckout`,
  `EnterCustomerInformation`, `OpenCartPreparedWith`, `CreateBooking`, `ReadCreatedBooking`, `ObtainAuthToken`.
- A test is done when `npm run lint`, `npm run typecheck` and the run of your spec are green:
  `npx cova run -p <project> --no-interactive -- <path/to/file.spec.ts>`.

Every solution below was run green against the demo sites; your titles and names may differ.

| #   | Exercise                                   | Project | New code needed      | Level |
| --- | ------------------------------------------ | ------- | -------------------- | ----- |
| 1   | A locked-out user cannot log in            | demo    | none                 | ●○○   |
| 2   | The checkout asks for the last name        | demo    | none                 | ●○○   |
| 3   | A customer removes a product from the cart | demo    | page element, task   | ●●○   |
| 4   | A customer sorts the products by price     | demo    | page elements, task  | ●●○   |
| 5   | An admin changes the price of a booking    | demo    | API task             | ●●●   |
| 6   | A customer checks out a cart from earlier  | demo    | none (hybrid set-up) | ●●○   |

## 1. A locked-out user cannot log in

**Goal:** the user `locked_out_user` tries to log in and sees an error message. The environment already has a role for
it – look into `projects/demo/environments/demo.ts`.

**Hints:** `LogInAs(role)` works for every role. The login page already knows its error message.

::: details Solution
The test exists: `projects/demo/spec/web/shop/login/login.spec.ts`, "rejects a locked-out user with a clear message".

```ts
it('rejects a locked-out user with a clear message', { tag: ['@regression'] }, async ({ actor }) => {
  await actor.attemptsTo(
    LogInAs('lockedOut'),
    Ensure.that(LoginPage.errorMessage(), includes('this user has been locked out')),
  );
});
```

`includes` instead of `equals`: the test checks the part of the message that matters, not every word.
:::

## 2. The checkout asks for the last name

**Goal:** a customer fills in first name and postal code but no last name, continues, and sees which field is
missing.

**Hints:** look at "asks for the first name when it is missing" in `spec/web/shop/checkout/checkout.spec.ts`.
`EnterCustomerInformation` accepts an empty value.

::: details Solution
No new building blocks – only a new combination in `spec/web/shop/checkout/checkout.spec.ts`:

```ts
it('asks for the last name when it is missing', { tag: ['@regression'] }, async ({ actor }) => {
  await actor.attemptsTo(
    LogInAs('customer'),
    AddToCart('Sauce Labs Backpack'),
    OpenCart(),
    StartCheckout(),
    EnterCustomerInformation({
      firstName: testData.person.firstName(),
      lastName: '',
      postalCode: testData.location.zipCode(),
    }),
    Ensure.that(CheckoutPage.errorMessage(), equals('Error: Last Name is required')),
  );
});
```

The first name and postal code come from `testData`: they don't matter for this test, so they are random.
:::

## 3. A customer removes a product from the cart

**Goal:** the cart contains two products, the customer removes one; only the other one is left and the cart badge
shows `1`.

**Hints:** every product in the cart has its own "Remove" button. Find the button _inside_ the cart item with the
right name – look at `InventoryPage.addToCartButtonOf` for the same idea on the product list.

::: details Solution
The selectors come from a snapshot of the cart page: each item is `[data-test="inventory-item"]` inside
`[data-test="cart-list"]`, with its name in `[data-test="inventory-item-name"]` and a `button "Remove"`.

Page elements (`src/screenplay/shop/cart/CartPage.ts`, or as properties of `CartPage`):

```ts
/** Products in the cart. */
const cartItems = () =>
  PageElements.located(By.css('[data-test="cart-list"] [data-test="inventory-item"]')).describedAs(
    'cart items',
  );

/** The cart item with the given product name. */
const cartItemCalled = (name: string) =>
  cartItems()
    .where(Text.of(PageElement.located(By.css('[data-test="inventory-item-name"]'))), equals(name))
    .first()
    .describedAs(`cart item "${name}"`);

/** "Remove" button of a product in the cart. */
export const removeButtonOf = (name: string) =>
  PageElement.located(By.role('button', { name: 'Remove' }))
    .of(cartItemCalled(name))
    .describedAs(`"Remove" button of "${name}"`);
```

Task (`src/screenplay/shop/cart/tasks.ts`):

```ts
/** Removes the given products from the cart page. */
export const RemoveFromCart = (...names: string[]) =>
  Task.where(
    `#actor removes ${names.join(', ')} from the cart`,
    ...names.map((name) => Click.on(removeButtonOf(name))),
  );
```

Spec (`spec/web/shop/cart/cart.spec.ts`):

```ts
it('lets a customer remove a product from the cart', { tag: ['@regression'] }, async ({ actor }) => {
  await actor.attemptsTo(
    LogInAs('customer'),
    AddToCart('Sauce Labs Backpack', 'Sauce Labs Bike Light'),
    OpenCart(),
    RemoveFromCart('Sauce Labs Backpack'),
    Ensure.that(CartPage.itemNames(), equals(['Sauce Labs Bike Light'])),
    Ensure.that(InventoryPage.cartBadge(), equals('1')),
  );
});
```

Why `By.role('button', { name: 'Remove' })` and not `[data-test="remove-sauce-labs-backpack"]`? The test id contains
the product name, so you would need one selector per product. The button inside the named cart item works for all.
:::

## 4. A customer sorts the products by price

**Goal:** after choosing "Price (low to high)" the prices on the product list go up from the cheapest to the most
expensive.

**Hints:** the sort control is a drop-down (`combobox "Sort products"` in the snapshot); Serenity/JS selects an option
with `Select.option(…).from(…)`. Check the prices, not the names – two products cost the same.

::: details Solution
From the snapshot of the product list: the drop-down has `data-test="product-sort-container"`, every price
`data-test="inventory-item-price"`.

Page elements (`src/screenplay/shop/inventory/InventoryPage.ts`, or as properties of `InventoryPage`):

```ts
/** Sort drop-down above the product list. */
export const sortSelect = () =>
  PageElement.located(By.css('[data-test="product-sort-container"]')).describedAs('sort drop-down');

/** Prices of the products, in the order shown. */
export const productPrices = () =>
  Text.ofAll(
    PageElements.located(By.css('[data-test="inventory-item-price"]')).describedAs('product prices'),
  );
```

Task (`src/screenplay/shop/inventory/tasks.ts`):

```ts
/** Sorts the product list, e.g. `SortProductsBy('Price (low to high)')`. */
export const SortProductsBy = (option: string) =>
  Task.where(`#actor sorts the products by ${option}`, Select.option(option).from(sortSelect()));
```

Spec (`spec/web/shop/inventory/product-sort.spec.ts`):

```ts
it(
  'lets a customer sort the products by price, lowest first',
  { tag: ['@regression'] },
  async ({ actor }) => {
    await actor.attemptsTo(
      LogInAs('customer'),
      SortProductsBy('Price (low to high)'),
      Ensure.that(productPrices(), equals(['$7.99', '$9.99', '$15.99', '$15.99', '$29.99', '$49.99'])),
    );
  },
);
```

The expected list is fixed because the demo shop never changes its prices. For a real shop you would check that the
list is sorted, not which prices it contains.
:::

## 5. An admin changes the price of a booking

**Goal:** in `projects/demo`, create a booking with a price of 100, change the price to 250 with
`PATCH booking/<id>`, then read the booking and check the new price.

**Hints:** changing a booking needs the admin's token, like deleting it – look at `DeleteCreatedBooking` in
`src/screenplay/booking/bookings/tasks.ts`. The booking created by `CreateBooking` is deleted again after the test.

::: details Solution
Task (`src/screenplay/booking/bookings/tasks.ts`):

```ts
/** Changes the price of the booking remembered by `CreateBooking` – needs the token of an admin. */
export const ChangePriceOfCreatedBooking = (totalprice: number) =>
  Task.where(
    `#actor changes the price of the created booking to ${totalprice}`,
    ObtainAuthToken(),
    Send.a(
      PatchRequest.to(q`booking/${notes<BookingNotes>().get('bookingId')}`)
        .with({ totalprice })
        .using(
          Question.fromObject({
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              Cookie: q`token=${notes<BookingNotes>().get('authToken')}`,
            },
          }),
        ),
    ),
    Ensure.that(LastResponse.status(), equals(200)),
  );
```

Spec (`spec/api/booking/bookings/bookings.spec.ts`):

```ts
it(
  'lets an admin change the price of a booking',
  { tag: ['@regression', '@destructive'] },
  async ({ actor }) => {
    await actor.attemptsTo(
      CreateBooking(new BookingBuilder().with({ totalprice: 100 }).build()),
      ChangePriceOfCreatedBooking(250),
      ReadCreatedBooking(),
      Ensure.that(LastResponse.body<{ totalprice: number }>().totalprice, equals(250)),
    );
  },
);
```

`@destructive`, because the test changes data on a shared system – even though it cleans up after itself.
:::

## 6. A customer checks out a cart from an earlier visit

**Goal:** the cart already contains the "Sauce Labs Onesie" when the customer arrives. The customer goes through the
checkout and the overview shows the total including tax.

**Hints:** do not click through the login and the product list – `OpenCartPreparedWith` prepares the cart through
cookie and browser storage (see [Hybrid](./hybrid)). Where does the spec belong: `spec/web` or `spec/hybrid`?

::: details Solution
No new building blocks. Spec (`spec/hybrid/shop/cart/prefilled-cart.spec.ts`):

```ts
it('lets a customer check out a cart from an earlier visit', { tag: ['@regression'] }, async ({ actor }) => {
  await actor.attemptsTo(
    OpenCartPreparedWith('customer', 'Sauce Labs Onesie'),
    StartCheckout(),
    EnterCustomerInformation({
      firstName: testData.person.firstName(),
      lastName: testData.person.lastName(),
      postalCode: testData.location.zipCode(),
    }),
    Ensure.that(CheckoutPage.total(), includes('$8.63')),
  );
});
```

$8.63 is the price of $7.99 plus $0.64 tax. The spec belongs in `spec/hybrid`: the set-up uses the browser storage,
the check the UI.
:::
