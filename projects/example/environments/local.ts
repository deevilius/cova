import { defineEnvironment, plaintext, secret } from '@comdirect-qa/voight-core';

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
    admin: {
      username: 'admin',
      password: plaintext('password123', { reason: 'publicly documented restful-booker demo credentials' }),
    },
  },
  databases: {
    main: {
      connectString: 'localhost:1521/FREEPDB1',
      user: 'voight',
      password: secret('LOCAL_DB_PASSWORD'),
    },
  },
  timeouts: { test: 60_000, expect: 5_000, navigation: 30_000 },
  features: { bookingCleanup: true },
});
