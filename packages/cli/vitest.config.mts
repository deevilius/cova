import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    coverage: coverage({ lines: 70, functions: 70, branches: 64, statements: 70 }),
  },
});
