import { defineConfig } from '@playwright/test';

/**
 * COVA Studio in a real browser against the practice mode (decision 0012): the built app, the real server and
 * clients, simulated Jira, Confluence, Octane and Jenkins. Run with: npm run test:studio (after npm run build).
 */
export default defineConfig({
  testDir: '.',
  outputDir: '../../../target/studio-e2e',
  // one practice workspace and one Studio at a time
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  timeout: 60_000,
  reporter: 'list',
  use: { trace: 'retain-on-failure', viewport: { width: 1440, height: 900 }, colorScheme: 'light' },
});
