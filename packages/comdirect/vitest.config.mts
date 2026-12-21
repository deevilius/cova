import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: coverage({ lines: 75, functions: 69, branches: 69, statements: 75 }),
  },
});
