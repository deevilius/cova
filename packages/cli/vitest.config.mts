import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    coverage: coverage({ lines: 75, functions: 72, branches: 69, statements: 75 }),
  },
});
