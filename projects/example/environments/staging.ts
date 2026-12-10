import { defineEnvironment, secret } from '@comdirect-qa/tyrell-core';

export default defineEnvironment({
  name: 'staging',
  description: 'Shared integration environment',
  baseUrl: 'https://demo.playwright.dev/todomvc/',
  apiUrl: 'https://restful-booker.herokuapp.com/',
  credentials: {
    admin: { username: 'admin', password: secret('STAGING_ADMIN_PASSWORD') },
  },
  databases: {
    main: {
      connectString: secret('STAGING_DB_CONNECT_STRING'),
      user: 'tyrell_test',
      password: secret('STAGING_DB_PASSWORD'),
      poolMax: 8,
    },
  },
  retries: 1,
  timeouts: { test: 90_000, expect: 10_000 },
  features: { bookingCleanup: true },
});
