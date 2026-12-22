import js from '@eslint/js';
import tseslint from 'typescript-eslint';

import cova from './eslint/cova-rules/index.mjs';
import { projectRules } from './eslint/cova-rules/projectRules.mjs';

export default tseslint.config(
  {
    ignores: [
      // git worktrees of Claude Code sessions: other checkouts with their own config, never part of this one
      '.claude/worktrees/**',
      '**/node_modules/**',
      '**/dist/**',
      '**/target/**',
      '**/test-results/**',
      '**/playwright-report/**',
      'docs/api/**',
      'docs/.vitepress/dist/**',
      'docs/.vitepress/cache/**',
      'packages/engine/docs/**',
      'packages/server/studio/**',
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
  // The command layer (cova-engine) is shared by two front ends: the terminal (cova-cli) and COVA Studio
  // (cova-server). It knows neither of them, and the server does not know the terminal. A package that is only
  // hoisted into node_modules would otherwise be importable without being declared.
  {
    files: ['packages/engine/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@comdirect-qa/cova-cli',
                '@comdirect-qa/cova-cli/*',
                '@comdirect-qa/cova-server',
                '@comdirect-qa/cova-server/*',
              ],
              message:
                'cova-engine must not import a front end (cova-cli, cova-server). Move the shared code here.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/server/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@comdirect-qa/cova-cli', '@comdirect-qa/cova-cli/*'],
              message:
                'The Studio server must not import the terminal front end (cova-cli). Use cova-engine.',
            },
          ],
        },
      ],
    },
  },
  // COVA Studio runs in the browser: from the server it takes the types of the API, never code. Those types also make the
  // globals of Node.js known to its type check, so they are named here.
  {
    files: ['packages/studio/src/**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@comdirect-qa/*'],
              allowTypeImports: true,
              message: 'COVA Studio runs in the browser – only "import type" from the other packages.',
            },
            { group: ['node:*'], message: 'COVA Studio runs in the browser, without Node.js.' },
          ],
        },
      ],
      'no-restricted-globals': ['error', 'process', 'Buffer', 'require', 'global', '__dirname', '__filename'],
    },
  },
  // COVA conventions of the test projects (eslint/cova-rules): enforced mechanically instead of only as prose rules.
  // Levels and tags come from cova.rules.ts of the repository and of each project (docs/guide/rules.md).
  ...projectRules(import.meta.dirname, cova),
);
