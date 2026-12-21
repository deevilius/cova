import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    coverage: coverage({ lines: 81, functions: 77, branches: 74, statements: 81 }),
  },
});
