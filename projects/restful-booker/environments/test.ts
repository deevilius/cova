import { defineEnvironment, plaintext } from '@comdirect-qa/cova-core';

/**
 * restful-booker, a public demo API for API testing. Its admin login is publicly documented
 * in its API documentation: https://restful-booker.herokuapp.com/apidoc/index.html
 */
export default defineEnvironment({
  name: 'test',
  // public demo API with publicly documented credentials: agents may call it without asking
  ai: 'auto',
  baseUrl: 'https://restful-booker.herokuapp.com/',
  apiUrl: 'https://restful-booker.herokuapp.com/',
  credentials: {
    admin: {
      username: 'admin',
      password: plaintext('password123', {
        reason: 'public restful-booker demo password, shown in its API documentation',
      }),
    },
  },
  timeouts: { test: 60_000, expect: 5_000 },
});
