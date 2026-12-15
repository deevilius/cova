import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    coverage: coverage({ lines: 54, functions: 55, branches: 54, statements: 54 }),
  },
});
