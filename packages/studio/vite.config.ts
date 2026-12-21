import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

// The app is served by "cova app" from 127.0.0.1 (packages/cli/src/server), which also guards the API with a
// session cookie – so there is no separate dev server: "npm run dev" rebuilds dist/ on every change, reload the page
// that "cova app" opened.
export default defineConfig({
  plugins: [react()],
  base: '/',
  build: { outDir: 'dist', emptyOutDir: true, sourcemap: true },
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    coverage: coverage({ lines: 70, functions: 70, branches: 60, statements: 70 }),
  },
});
