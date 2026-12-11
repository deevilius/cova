import { Task } from '@serenity-js/core';
import { Click, Enter } from '@serenity-js/web';

import { CheckoutPage } from './CheckoutPage';

/** Shipping data entered on the "Your Information" page. */
export interface Customer {
  firstName: string;
  lastName: string;
  postalCode: string;
}

/** Fills in the "Your Information" page and continues to the overview. */
export const EnterCustomerInformation = (customer: Customer) =>
  Task.where(
    `#actor enters the information of ${customer.firstName} ${customer.lastName}`,
    Enter.theValue(customer.firstName).into(CheckoutPage.firstName()),
    Enter.theValue(customer.lastName).into(CheckoutPage.lastName()),
    Enter.theValue(customer.postalCode).into(CheckoutPage.postalCode()),
    Click.on(CheckoutPage.continueButton()),
  );

/** Continues without entering any information (to check the validation). */
export const ContinueWithoutInformation = () =>
  Task.where('#actor continues without entering any information', Click.on(CheckoutPage.continueButton()));

/** Confirms the order on the overview page. */
export const FinishOrder = () =>
  Task.where('#actor finishes the order', Click.on(CheckoutPage.finishButton()));
