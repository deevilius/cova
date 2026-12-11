import { Task } from '@serenity-js/core';
import { LogIn, NavigateTo } from '@comdirect-qa/voight-core';

import { LoginPage } from './LoginPage';

/** Opens the shop and logs in with the credentials of a role of the environment, e.g. `LogInAs('customer')`. */
export const LogInAs = (role: string) =>
  Task.where(
    `#actor logs in as ${role}`,
    NavigateTo.homePage(),
    LogIn.as(role).using({
      username: LoginPage.username(),
      password: LoginPage.password(),
      submit: LoginPage.submit(),
    }),
  );
