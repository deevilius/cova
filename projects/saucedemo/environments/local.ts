import { defineEnvironment, plaintext } from '@comdirect-qa/cova-core';

/** Sauce Labs demo shop. All users and the password are publicly documented on the login page. */
export default defineEnvironment({
  name: 'local',
  // public demo shop, publicly documented demo users: agents may click without asking
  ai: 'auto',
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
