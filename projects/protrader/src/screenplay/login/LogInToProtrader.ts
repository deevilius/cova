import { Customer } from '@comdirect-qa/cova-comdirect';
import { LogIn } from '@comdirect-qa/cova-core';

import { LoginPage } from './LoginPage';

/** The actor logs in to Protrader as itself, with the credentials of its own test customer: `LogInToProtrader()`. */
export const LogInToProtrader = () =>
  LogIn.with({ username: Customer.username(), password: Customer.password() }).using({
    username: LoginPage.username(),
    password: LoginPage.password(),
    submit: LoginPage.submit(),
  });
