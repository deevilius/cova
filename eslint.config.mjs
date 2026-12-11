import js from '@eslint/js';
import tseslint from 'typescript-eslint';

import voight from './eslint/voight-rules/index.mjs';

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
  // Voight-Konventionen der Testprojekte (eslint/voight-rules): mechanisch durchgesetzt statt nur als Prosa-Regel.
  {
    files: ['projects/**/*.{ts,mts,cts,js,mjs,cjs}'],
    ...voight.configs.recommended,
  },
);
