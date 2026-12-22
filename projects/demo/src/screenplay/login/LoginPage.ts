import { By, PageElement, Text } from '@serenity-js/web';

/** Login form of the Swag Labs shop (selectors from a playwright-cli snapshot of https://www.saucedemo.com). */
export const LoginPage = {
  username: () => PageElement.located(By.css('[data-test="username"]')).describedAs('username field'),
  password: () => PageElement.located(By.css('[data-test="password"]')).describedAs('password field'),
  submit: () => PageElement.located(By.css('[data-test="login-button"]')).describedAs('login button'),
  errorMessage: () =>
    Text.of(PageElement.located(By.css('[data-test="error"]')).describedAs('login error message')),
};
