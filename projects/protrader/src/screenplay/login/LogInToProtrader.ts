import { LogIn } from '@comdirect-qa/voight-core';

import { LoginPage } from './LoginPage';

/** Logs in with the credentials of a test customer role of the environment, e.g. `LogInToProtrader.as('depotkunde')`. */
export const LogInToProtrader = {
  as: (role: string) =>
    LogIn.as(role).using({
      username: LoginPage.username(),
      password: LoginPage.password(),
      submit: LoginPage.submit(),
    }),
};
