import { defineEnvironment, plaintext } from '@comdirect-qa/cova-core';

const shopPassword = () =>
  plaintext('secret_sauce', { reason: 'public saucedemo demo password, shown on the login page' });

/**
 * Two public demo applications as one system: the web shop SauceDemo (`baseUrl`) and the booking API restful-booker
 * (`apiUrl`, https://restful-booker.herokuapp.com/apidoc/index.html). All credentials are publicly documented there.
 */
export default defineEnvironment({
  name: 'demo',
  description: 'SauceDemo (web) and restful-booker (API)',
  // public demo applications, publicly documented demo users: agents may click without asking
  ai: 'auto',
  baseUrl: 'https://www.saucedemo.com',
  apiUrl: 'https://restful-booker.herokuapp.com/',
  credentials: {
    customer: { username: 'standard_user', password: shopPassword() },
    lockedOut: { username: 'locked_out_user', password: shopPassword() },
    admin: {
      username: 'admin',
      password: plaintext('password123', {
        reason: 'public restful-booker demo password, shown in its API documentation',
      }),
    },
  },
  timeouts: { test: 60_000, expect: 5_000 },
});
