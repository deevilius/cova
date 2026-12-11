import { defineEnvironment, plaintext } from '@comdirect-qa/voight-core';

/** Sauce Labs demo shop. All users and the password are publicly documented on the login page. */
export default defineEnvironment({
  name: 'local',
  baseUrl: 'https://www.saucedemo.com',
  credentials: {
    customer: {
      username: 'standard_user',
      password: plaintext('secret_sauce', {
        reason: 'public saucedemo demo password, shown on the login page',
      }),
    },
    lockedOut: {
      username: 'locked_out_user',
      password: plaintext('secret_sauce', {
        reason: 'public saucedemo demo password, shown on the login page',
      }),
    },
  },
  timeouts: { test: 60_000, expect: 5_000 },
});
