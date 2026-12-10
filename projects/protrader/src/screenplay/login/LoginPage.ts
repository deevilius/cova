import { By, PageElement } from '@serenity-js/web';

/**
 * Login form of Protrader.
 * TODO(work PC): replace the placeholder selectors with the real ones (prefer data-testid attributes).
 */
export const LoginPage = {
  username: () => PageElement.located(By.css('[data-testid="login-username"]')).describedAs('username field'),
  password: () => PageElement.located(By.css('[data-testid="login-password"]')).describedAs('password field'),
  submit: () => PageElement.located(By.css('[data-testid="login-submit"]')).describedAs('login button'),
};
