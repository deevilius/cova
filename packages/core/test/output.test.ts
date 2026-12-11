import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { defineEnvironment, stageFolder, stageOutput } from '../src/config';
import { DEFAULT_MAX_HISTORY, defineVoightConfig } from '../src/playwright/defineVoightConfig';

const environments = [
  defineEnvironment({ name: 'int', baseUrl: 'https://int.example.com' }),
  defineEnvironment({ name: 'abn', baseUrl: 'https://abn.example.com' }),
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

describe('defineVoightConfig reports', () => {
  const previous = process.env.TEST_ENV;
  afterEach(() => {
    if (previous === undefined) {
      delete process.env.TEST_ENV;
    } else {
      process.env.TEST_ENV = previous;
    }
  });

  const reporters = (config: ReturnType<typeof defineVoightConfig>) =>
    JSON.stringify(config.reporter).replaceAll('\\\\', '/');

  it('writes the reports of a stage into target/<stage>', () => {
    process.env.TEST_ENV = 'abn';
    const config = defineVoightConfig({ environments, rootDir: '/project' });
    const json = reporters(config);

    expect(json).toContain('/project/target/abn/serenity-report');
    expect(json).toContain('/project/target/abn/junit/results.xml');
    expect(json).toContain('/project/target/abn/results.json');
    expect(json).toContain(`"maxHistory":${DEFAULT_MAX_HISTORY}`);
    expect(config.outputDir?.replaceAll('\\', '/')).toContain('/project/target/abn/test-results');
  });

  it('uses the first stage by default and a combined folder for several stages', () => {
    delete process.env.TEST_ENV;
    expect(reporters(defineVoightConfig({ environments, rootDir: '/project' }))).toContain('target/int/');

    process.env.TEST_ENV = 'int,abn';
    expect(
      reporters(defineVoightConfig({ environments, rootDir: '/project', report: { maxHistory: 5 } })),
    ).toMatch(/target\/int\+abn\/serenity-report.*"maxHistory":5/);
  });
});
