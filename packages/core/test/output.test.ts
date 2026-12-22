import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defineEnvironment, plaintext, secret, stageFolder, stageOutput } from '../src/config';
import { DEFAULT_MAX_HISTORY, defineCovaConfig } from '../src/playwright/defineCovaConfig';
import { createRedactor, REDACTED } from '../src/reporting/redact';
import { resolveRedaction } from '../src/reporting/RedactingHtmlReporter';

const environments = [
  defineEnvironment({ ai: 'auto', name: 'int', baseUrl: 'https://int.example.com' }),
  defineEnvironment({ ai: 'auto', name: 'abn', baseUrl: 'https://abn.example.com' }),
];

describe('stageOutput', () => {
  it('gives every stage its own folder', () => {
    const output = stageOutput('target', 'int');

    expect(output.root).toBe(path.join('target', 'int'));
    expect(output.serenityReport).toBe(path.join('target', 'int', 'serenity-report'));
    expect(output.playwrightReport).toBe(path.join('target', 'int', 'playwright-report'));
    expect(output.junit).toBe(path.join('target', 'int', 'junit', 'results.xml'));
    expect(output.results).toBe(path.join('target', 'int', 'results.json'));
  });

  it('joins several stages of one run', () => {
    expect(stageFolder(['int', 'abn'])).toBe('int+abn');
    expect(() => stageFolder([])).toThrow();
  });
});

describe('defineCovaConfig reports', () => {
  const previous = process.env.TEST_ENV;
  afterEach(() => {
    if (previous === undefined) {
      delete process.env.TEST_ENV;
    } else {
      process.env.TEST_ENV = previous;
    }
  });

  const reporters = (config: ReturnType<typeof defineCovaConfig>) =>
    JSON.stringify(config.reporter).replaceAll('\\\\', '/');

  it('writes the reports of a stage into target/<stage>', () => {
    process.env.TEST_ENV = 'abn';
    const config = defineCovaConfig({ environments, rootDir: '/project' });
    const json = reporters(config);

    expect(json).toContain('/project/target/abn/serenity-report');
    expect(json).toContain('/project/target/abn/junit/results.xml');
    expect(json).toContain('/project/target/abn/results.json');
    expect(json).toContain(`"maxHistory":${DEFAULT_MAX_HISTORY}`);
    expect(config.outputDir?.replaceAll('\\', '/')).toContain('/project/target/abn/test-results');
  });

  it('uses the first stage by default and a combined folder for several stages', () => {
    delete process.env.TEST_ENV;
    expect(reporters(defineCovaConfig({ environments, rootDir: '/project' }))).toContain('target/int/');

    process.env.TEST_ENV = 'int,abn';
    expect(
      reporters(defineCovaConfig({ environments, rootDir: '/project', report: { maxHistory: 5 } })),
    ).toMatch(/target\/int\+abn\/serenity-report.*"maxHistory":5/);
  });
});

describe('defineCovaConfig – secrets', () => {
  const VARIABLE = 'COVA_TEST_CUSTOMER_PASSWORD';
  afterEach(() => {
    delete process.env[VARIABLE];
  });

  it('never puts secret values into the reporter options, which Playwright writes to results.json', () => {
    process.env[VARIABLE] = 'Geheim-pw-4711';
    const config = defineCovaConfig({
      environments: [
        defineEnvironment({
          ai: 'auto',
          name: 'int',
          baseUrl: 'https://int.example.com',
          credentials: {
            customer: { username: 'kim', password: secret(VARIABLE) },
            demo: {
              username: 'demo',
              password: plaintext('public-demo', { reason: 'documented demo login' }),
            },
          },
        }),
      ],
      rootDir: '/project',
    });
    const json = JSON.stringify(config);

    expect(json).not.toContain('Geheim-pw-4711');
    expect(json).toContain(`"variables":["${VARIABLE}","COVA_PLAINTEXT_1"]`);
    expect(JSON.stringify(config.reporter)).not.toContain('public-demo');
  });

  it('lets the reporter look up the secret values itself', () => {
    expect(
      resolveRedaction(
        { keys: ['kontonummer'], variables: [VARIABLE, 'UNSET_VARIABLE'], values: ['public-demo'] },
        { [VARIABLE]: 'Geheim-pw-4711' },
      ),
    ).toEqual({ keys: ['kontonummer'], values: ['public-demo', 'Geheim-pw-4711'] });

    const redact = createRedactor(
      resolveRedaction({ variables: [VARIABLE] }, { [VARIABLE]: 'Geheim-pw-4711' }),
    );
    expect(redact('login with Geheim-pw-4711')).toBe(`login with ${REDACTED}`);
  });
});
