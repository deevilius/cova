import { defineConfig } from 'vitest/config';

import { coverage } from '../../vitest.coverage.mjs';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    // the terminal front end only: most of what cova does is measured in cova-engine, whose tests cover it
    coverage: coverage({ lines: 50, functions: 53, branches: 40, statements: 50 }),
  },
});
