import { type Answerable, Task } from '@serenity-js/core';
import { Click, Enter, type PageElement } from '@serenity-js/web';

import { Environment } from '../abilities/UseEnvironment';

export interface LoginForm {
  username: Answerable<PageElement>;
  password: Answerable<PageElement>;
  submit: Answerable<PageElement>;
}

/** Username and password to log in with, e.g. questions about the actor's own test customer. */
export interface LoginCredentials {
  username: Answerable<string>;
  /** Wrap it in `Masked.valueOf(…)` (or use a question that does) so the report never shows it. */
  password: Answerable<string>;
}

/**
 * Generic form login.
 *
 * @example
 * // credentials of a role defined in the environment, e.g. a technical user
 * LogIn.as('admin').using({ username: LoginPage.username(), password: LoginPage.password(), submit: LoginPage.submit() })
 *
 * // credentials the actor brings along, e.g. a test customer of a persona
 * LogIn.with({ username: Customer.username(), password: Customer.password() }).using(LoginPage)
 */
export class LogIn {
  static as(role: string) {
    return {
      using: (form: LoginForm): Task =>
        Task.where(
          `#actor logs in as ${role}`,
          Enter.theValue(Environment.username(role)).into(form.username),
          Enter.theValue(Environment.password(role)).into(form.password),
          Click.on(form.submit),
        ),
    };
  }

  static with(credentials: LoginCredentials) {
    return {
      using: (form: LoginForm): Task =>
        Task.where(
          '#actor logs in',
          Enter.theValue(credentials.username).into(form.username),
          Enter.theValue(credentials.password).into(form.password),
          Click.on(form.submit),
        ),
    };
  }
}
