import { defineEnvironment, secret } from '@comdirect-qa/voight-core';

/**
 * Production: smoke tests only. Destructive tests are excluded and the database is read-only.
 */
export default defineEnvironment({
  name: 'prod',
  description: 'Production – read-only smoke tests',
  baseUrl: 'https://demo.playwright.dev/todomvc/',
  apiUrl: 'https://restful-booker.herokuapp.com/',
  credentials: {
    admin: { username: 'admin', password: secret('PROD_ADMIN_PASSWORD') },
  },
  databases: {
    main: {
      connectString: secret('PROD_DB_CONNECT_STRING'),
      user: 'voight_readonly',
      password: secret('PROD_DB_PASSWORD'),
      readOnly: true,
    },
  },
  production: true,
  onlyTags: ['@smoke'],
  excludeTags: ['@destructive'],
  retries: 2,
  features: { bookingCleanup: false },
});
