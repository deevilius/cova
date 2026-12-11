import { secretPrefix } from './project';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const cliVersion: string = require('../package.json').version;

const SERENITY_VERSION = '^3.49.1';
const PLAYWRIGHT_VERSION = '~1.65.2';

export interface ProjectOptions {
  packageName: string;
  baseUrl: string;
  apiUrl?: string;
}

export interface EnvironmentOptions {
  name: string;
  baseUrl: string;
  apiUrl?: string;
  withDatabase?: boolean;
}

export function projectFiles(options: ProjectOptions): Record<string, string> {
  return {
    'package.json': `${JSON.stringify(
      {
        name: options.packageName,
        version: '0.1.0',
        private: true,
        scripts: {
          test: 'voight run',
          'test:smoke': 'voight run --tag @smoke',
          doctor: 'voight doctor',
          report: 'voight report',
          typecheck: 'tsc --noEmit',
        },
        dependencies: {
          '@serenity-js/assertions': SERENITY_VERSION,
          '@serenity-js/core': SERENITY_VERSION,
          '@serenity-js/html-reporter': SERENITY_VERSION,
          '@serenity-js/playwright-test': SERENITY_VERSION,
          '@serenity-js/rest': SERENITY_VERSION,
          '@serenity-js/web': SERENITY_VERSION,
          '@comdirect-qa/voight-cli': `^${cliVersion}`,
          '@comdirect-qa/voight-core': `^${cliVersion}`,
        },
        devDependencies: {
          '@playwright/test': PLAYWRIGHT_VERSION,
          '@types/node': '^24.0.0',
          typescript: '~6.0.3',
        },
      },
      null,
      2,
    )}\n`,

    'tsconfig.json': `${JSON.stringify(
      {
        compilerOptions: {
          target: 'ES2023',
          lib: ['ES2023', 'DOM'],
          module: 'nodenext',
          moduleResolution: 'nodenext',
          strict: true,
          esModuleInterop: true,
          skipLibCheck: true,
          noEmit: true,
          types: ['node'],
        },
        include: ['playwright.config.ts', 'environments', 'src', 'spec'],
      },
      null,
      2,
    )}\n`,

    'playwright.config.ts': `import { defineVoightConfig } from '@comdirect-qa/voight-core';

import { environments } from './environments';

/**
 * Projects: <environment>-<browser> for web/hybrid specs, <environment>-api for API/DB specs.
 * Run with: npx voight run --env local [--browsers chromium,firefox] [--tag @smoke]
 */
export default defineVoightConfig({
  environments,
  browsers: ['chromium'],
  rootDir: __dirname,
  report: { title: '${options.packageName}', maxHistory: 30 },
});
`,

    'environments/index.ts': `import local from './local';

/** All environments of this project. The first one is the default. Add more with: npx voight new env <name> */
export const environments = [local];
`,

    'environments/local.ts': environmentFile({
      name: 'local',
      baseUrl: options.baseUrl,
      apiUrl: options.apiUrl,
    }),

    'src/screenplay/README.md': `# Screenplay building blocks

Put page elements, tasks and questions specific to the application under test here, e.g.

\`\`\`ts
// src/screenplay/login/LoginPage.ts
export const LoginPage = {
  username: () => PageElement.located(By.css('#username')).describedAs('username field'),
};
\`\`\`
`,

    'spec/web/home.spec.ts': specFile('web', 'home'),
    'spec/api/health.spec.ts': specFile('api', 'health'),
    'spec/web/accessibility.spec.ts': specFile('a11y', 'accessibility'),

    '.env.example': `# Copy to .env.<environment> (git-ignored). In CI, provide these as secrets.
LOCAL_ADMIN_PASSWORD=
`,

    '.gitignore': `node_modules/
target/
.env
.env.*
!.env.example
`,

    'README.md': `# ${options.packageName}

Automated tests based on Voight (Serenity/JS + Playwright Test).

**New here?** \`npx vk\` opens a menu for everything, \`npx vk docs start\` the documentation (offline).

\`\`\`sh
npm install
npx playwright install chromium
npx voight doctor          # check environments and secrets
npx voight run             # run all tests against the default environment
npx voight run --env local --tag @smoke
npx voight report          # open the Serenity/JS report (one per stage, with history)
npx voight docs            # documentation in your browser
\`\`\`

Scaffold more:

\`\`\`sh
npx voight new env staging --base-url https://staging.example.com
npx voight new spec web checkout
\`\`\`
`,
  };
}

export function environmentFile(options: EnvironmentOptions): string {
  const prefix = secretPrefix(options.name);
  const database = options.withDatabase
    ? `
  databases: {
    main: {
      connectString: secret('${prefix}_DB_CONNECT_STRING'),
      user: secret('${prefix}_DB_USER'),
      password: secret('${prefix}_DB_PASSWORD'),
    },
  },`
    : '';

  return `import { defineEnvironment, secret } from '@comdirect-qa/voight-core';

export default defineEnvironment({
  name: '${options.name}',
  baseUrl: '${options.baseUrl}',${options.apiUrl ? `\n  apiUrl: '${options.apiUrl}',` : ''}
  credentials: {
    admin: { username: 'admin', password: secret('${prefix}_ADMIN_PASSWORD', { optional: true }) },
  },${database}
  timeouts: { test: 60_000, expect: 5_000 },
  // excludeTags: ['@destructive'],
  // accessibility: { standard: 'wcag21aa', minImpact: 'serious' },
});
`;
}

export function environmentSecrets(options: EnvironmentOptions): string[] {
  const prefix = secretPrefix(options.name);
  return [
    `${prefix}_ADMIN_PASSWORD`,
    ...(options.withDatabase
      ? [`${prefix}_DB_CONNECT_STRING`, `${prefix}_DB_USER`, `${prefix}_DB_PASSWORD`]
      : []),
  ];
}

export const specKinds = ['web', 'api', 'hybrid', 'db', 'a11y'] as const;
export type SpecKind = (typeof specKinds)[number];

/** Directory of a spec kind, relative to `spec/`. Accessibility specs need a browser, so they live in `web`. */
export function specDirectory(kind: SpecKind): string {
  return kind === 'a11y' ? 'web' : kind;
}

export function specFile(kind: SpecKind, name: string): string {
  const title = name.replace(/[-_]+/g, ' ').replace(/^./, (char) => char.toUpperCase());
  switch (kind) {
    case 'web':
      return `import { Ensure, includes } from '@serenity-js/assertions';
import { Page } from '@serenity-js/web';
import { describe, it, NavigateTo } from '@comdirect-qa/voight-core';

describe('${title}', () => {
  it('shows the home page', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      NavigateTo.homePage(),
      Ensure.that(Page.current().url().href, includes('http')),
    );
  });
});
`;
    case 'api':
      return `import { Ensure, isLessThan } from '@serenity-js/assertions';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';
import { describe, it } from '@comdirect-qa/voight-core';

describe('${title} (API)', () => {
  it('responds', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      Send.a(GetRequest.to('/')),
      Ensure.that(LastResponse.status(), isLessThan(500)),
    );
  });
});
`;
    case 'hybrid':
      return `import { Ensure, includes, isLessThan } from '@serenity-js/assertions';
import { GetRequest, LastResponse, Send } from '@serenity-js/rest';
import { Page } from '@serenity-js/web';
import { describe, it, NavigateTo, SetLocalStorageItem } from '@comdirect-qa/voight-core';

/** Hybrid: prepare state through the API, verify it through the UI. */
describe('${title} (hybrid)', () => {
  it('uses data from the API in the browser', { tag: ['@regression'] }, async ({ actor }) => {
    await actor.attemptsTo(
      Send.a(GetRequest.to('/')),
      Ensure.that(LastResponse.status(), isLessThan(400)),
      NavigateTo.homePage(),
      SetLocalStorageItem.called('voight:last-api-status').to(LastResponse.status()),
      NavigateTo.homePage(),
      // TODO: replace with a check of your UI that relies on the state prepared via the API
      Ensure.that(Page.current().url().href, includes('http')),
    );
  });
});
`;
    case 'db':
      return `import { Ensure, equals } from '@serenity-js/assertions';
import { databaseUnavailable, describe, ExecuteQuery, it, QueryResult, test } from '@comdirect-qa/voight-core';

describe('${title} (database)', () => {
  test.skip(({ env }) => databaseUnavailable(env) !== undefined, 'database not available in this environment');

  it('is reachable', { tag: ['@smoke'] }, async ({ actor }) => {
    await actor.attemptsTo(
      ExecuteQuery.of('SELECT 1 AS ALIVE FROM dual'),
      Ensure.that(QueryResult.valueOf('ALIVE'), equals(1)),
    );
  });
});
`;
    case 'a11y':
      return `import { describe, EnsureAccessible, it, NavigateTo } from '@comdirect-qa/voight-core';

/** Accessibility checks (axe-core). Defaults come from the "accessibility" section of the environment. */
describe('${title}', () => {
  it('has no serious accessibility violations on the home page', { tag: ['@a11y'] }, async ({ actor }) => {
    await actor.attemptsTo(NavigateTo.homePage(), EnsureAccessible.page({ minImpact: 'serious' }));
  });
});
`;
  }
}
