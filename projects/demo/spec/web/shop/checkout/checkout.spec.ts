import { Ensure, equals, includes } from '@serenity-js/assertions';
import { describe, it, testCase, testData } from '@comdirect-qa/cova-core';

import { StartCheckout } from '../../../../src/screenplay/shop/cart';
import {
  CheckoutPage,
  ContinueWithoutInformation,
  EnterCustomerInformation,
  FinishOrder,
} from '../../../../src/screenplay/shop/checkout';
import { AddToCart, OpenCart } from '../../../../src/screenplay/shop/inventory';
import { LogInAs } from '../../../../src/screenplay/shop/login';

describe('Checkout', () => {
  it(
    'lets a customer order a product',
    { tag: ['@regression'], annotation: [testCase('SAUCE-TC-0005')] },
    async ({ actor }) => {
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
    },
  );

  it(
    'asks for the first name when it is missing',
    { tag: ['@regression'], annotation: [testCase('SAUCE-TC-0006')] },
    async ({ actor }) => {
      await actor.attemptsTo(
        LogInAs('customer'),
        AddToCart('Sauce Labs Backpack'),
        OpenCart(),
        StartCheckout(),
        ContinueWithoutInformation(),
        Ensure.that(CheckoutPage.errorMessage(), equals('Error: First Name is required')),
      );
    },
  );
});
