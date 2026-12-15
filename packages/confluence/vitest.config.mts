import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: coverage({ lines: 77, functions: 89, branches: 57, statements: 78 }),
  },
});
