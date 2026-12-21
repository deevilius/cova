import js from '@eslint/js';
import tseslint from 'typescript-eslint';

import cova from './eslint/cova-rules/index.mjs';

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
  // Layers of the CLI package: the command layer (commands, quality, acp, ai, model, ui) is shared by two front
  // ends, the terminal (handlers, cli.ts) and COVA Studio (server). It must not know either of them, and the two
  // front ends don't import each other – except `cova app`, whose handler starts the server.
  {
    files: ['packages/cli/src/{commands,quality,acp,ai,model,ui}/**/*.ts', 'packages/cli/src/*.ts'],
    ignores: ['packages/cli/src/{cli,index,commandSpec,help,interactive}.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/handlers/*', '**/server/*'],
              message:
                'The command layer of the CLI must not import a front end (handlers/, server/). Move the shared ' +
                'code into the command layer instead.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/cli/src/server/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/handlers/*', '**/cli.js', '**/commandSpec.js', '**/help.js', '**/interactive.js'],
              message: 'The Studio server must not import the terminal front end. Use the command layer.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['packages/cli/src/handlers/**/*.ts'],
    ignores: ['packages/cli/src/handlers/app.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['**/server/*'],
              message:
                'Terminal handlers must not import the Studio server (only handlers/app.ts starts it).',
            },
          ],
        },
      ],
    },
  },
  // COVA conventions of the test projects (eslint/cova-rules): enforced mechanically instead of only as prose rules.
  {
    files: ['projects/**/*.{ts,mts,cts,js,mjs,cjs}'],
    ...cova.configs.recommended,
  },
);
