import { Ensure, equals, includes } from '@serenity-js/assertions';
import { describe, it, testData } from '@comdirect-qa/voight-core';

import { StartCheckout } from '../../src/screenplay/cart';
import {
  CheckoutPage,
  ContinueWithoutInformation,
  EnterCustomerInformation,
  FinishOrder,
} from '../../src/screenplay/checkout';
import { AddToCart, OpenCart } from '../../src/screenplay/inventory';
import { LogInAs } from '../../src/screenplay/login';

describe('Checkout', () => {
  it('lets a customer order a product', { tag: ['@regression'] }, async ({ actor }) => {
    await actor.attemptsTo(
      LogInAs('customer'),
      AddToCart('Sauce Labs Backpack'),
      OpenCart(),
      StartCheckout(),
      EnterCustomerInformation({
        firstName: testData.person.firstName(),
        lastName: testData.person.lastName(),
        postalCode: testData.location.zipCode(),
      }),
      Ensure.that(CheckoutPage.total(), includes('$32.39')),
      FinishOrder(),
      Ensure.that(CheckoutPage.confirmation(), equals('Thank you for your order!')),
    );
  });

  it('asks for the first name when it is missing', { tag: ['@regression'] }, async ({ actor }) => {
    await actor.attemptsTo(
      LogInAs('customer'),
      AddToCart('Sauce Labs Backpack'),
      OpenCart(),
      StartCheckout(),
      ContinueWithoutInformation(),
      Ensure.that(CheckoutPage.errorMessage(), equals('Error: First Name is required')),
    );
  });
});
