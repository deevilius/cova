import js from '@eslint/js';
import tseslint from 'typescript-eslint';

import cova from './eslint/cova-rules/index.mjs';

export default tseslint.config(
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/target/**',
      '**/test-results/**',
      '**/playwright-report/**',
      'docs/api/**',
      'docs/.vitepress/dist/**',
      'docs/.vitepress/cache/**',
      'packages/cli/docs/**',
      'packages/cli/studio/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-empty-pattern': 'off',
    },
  },
  // COVA conventions of the test projects (eslint/cova-rules): enforced mechanically instead of only as prose rules.
  {
    files: ['projects/**/*.{ts,mts,cts,js,mjs,cjs}'],
    ...cova.configs.recommended,
  },
);
