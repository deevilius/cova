import { defineEnvironment, secret } from '@comdirect-qa/tyrell-core';

/**
 * Local development. The demo targets are public sandboxes; replace them with your own application.
 * Secrets come from `.env.local` (see `.env.example`).
 */
export default defineEnvironment({
  name: 'local',
  description: 'Developer machine with a local Oracle database (docker compose)',
  baseUrl: 'https://demo.playwright.dev/todomvc/',
  apiUrl: 'https://restful-booker.herokuapp.com/',
  credentials: {
    // public demo credentials of restful-booker – real credentials always belong in secret(...)
    admin: { username: 'admin', password: 'password123' },
  },
  databases: {
    main: {
      connectString: 'localhost:1521/FREEPDB1',
      user: 'tyrell',
      password: secret('LOCAL_DB_PASSWORD'),
    },
  },
  timeouts: { test: 60_000, expect: 5_000, navigation: 30_000 },
  features: { bookingCleanup: true },
});
