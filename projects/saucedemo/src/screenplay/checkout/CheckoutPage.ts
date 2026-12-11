import { By, PageElement, Text } from '@serenity-js/web';

/** The three checkout pages: your information, overview and confirmation. */
export const CheckoutPage = {
  firstName: () => PageElement.located(By.css('[data-test="firstName"]')).describedAs('first name field'),
  lastName: () => PageElement.located(By.css('[data-test="lastName"]')).describedAs('last name field'),
  postalCode: () => PageElement.located(By.css('[data-test="postalCode"]')).describedAs('postal code field'),
  continueButton: () => PageElement.located(By.css('[data-test="continue"]')).describedAs('continue button'),
  errorMessage: () =>
    Text.of(PageElement.located(By.css('[data-test="error"]')).describedAs('checkout error message')),
  total: () => Text.of(PageElement.located(By.css('[data-test="total-label"]')).describedAs('order total')),
  finishButton: () => PageElement.located(By.css('[data-test="finish"]')).describedAs('finish button'),
  confirmation: () =>
    Text.of(PageElement.located(By.css('[data-test="complete-header"]')).describedAs('order confirmation')),
};
