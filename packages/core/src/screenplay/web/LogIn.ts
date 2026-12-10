import { type Answerable, Task } from '@serenity-js/core';
import { Click, Enter, type PageElement } from '@serenity-js/web';

import { Environment } from '../abilities/UseEnvironment';

export interface LoginForm {
  username: Answerable<PageElement>;
  password: Answerable<PageElement>;
  submit: Answerable<PageElement>;
}

/**
 * Generic form login using the credentials of a role defined in the environment.
 *
 * @example
 * LogIn.as('admin').using({ username: LoginPage.username, password: LoginPage.password, submit: LoginPage.submit })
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
}
