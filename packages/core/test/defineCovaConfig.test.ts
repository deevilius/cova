import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { defineEnvironment, type EnvironmentDefinition, plaintext, tagRestriction } from '../src/config';
import { browserDevices, defineCovaConfig } from '../src/playwright/defineCovaConfig';

const int = defineEnvironment({ ai: 'auto', name: 'int', baseUrl: 'https://int.example.com' });
const abn = defineEnvironment({
  ai: 'auto',
  name: 'abn',
  baseUrl: 'https://abn.example.com',
  apiUrl: 'https://api.abn.example.com',
  retries: 1,
  timeouts: { test: 60_000, expect: 7_000, action: 5_000, navigation: 20_000 },
});
const prod = defineEnvironment({
  ai: 'blocked',
  name: 'prod',
  baseUrl: 'https://example.com',
  production: true,
  onlyTags: ['@prod-safe'],
  excludeTags: ['@destructive'],
});
const environments = [int, abn, prod];

/** Variables read by defineCovaConfig; restored after every test so the tests don't leak into each other. */
const CONTROLLED = ['TEST_ENV', 'TEST_BROWSERS', 'CI', 'COVA_PLAINTEXT_1'] as const;
let saved: Record<string, string | undefined>;
beforeEach(() => {
  saved = Object.fromEntries(CONTROLLED.map((name) => [name, process.env[name]]));
  CONTROLLED.forEach((name) => delete process.env[name]);
});
afterEach(() => {
  for (const [name, value] of Object.entries(saved)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
});

type Config = ReturnType<typeof defineCovaConfig>;
type ConfigProject = NonNullable<Config['projects']>[number];

const configFor = (options: Partial<Parameters<typeof defineCovaConfig>[0]> = {}): Config =>
  defineCovaConfig({ environments, rootDir: '/project', ...options });

const projectNames = (config: Config) => (config.projects ?? []).map((project) => project.name);

function project(config: Config, name: string): ConfigProject {
  const found = config.projects?.find((candidate) => candidate.name === name);
  if (!found) {
    throw new Error(`No project "${name}" in ${projectNames(config).join(', ')}`);
  }
  return found;
}

const use = (config: Config, name: string) => project(config, name).use as Record<string, unknown>;

describe('defineCovaConfig – project matrix', () => {
  it('creates one project per browser plus one api project for the first environment by default', () => {
    const config = configFor();

    expect(projectNames(config)).toEqual(['int-chromium', 'int-api']);
  });

  it('runs web and hybrid specs in browser projects, api and db specs in the api project', () => {
    const config = configFor();

    expect(project(config, 'int-chromium').testMatch).toEqual(['web/**/*.spec.ts', 'hybrid/**/*.spec.ts']);
    expect(project(config, 'int-api').testMatch).toEqual(['api/**/*.spec.ts', 'db/**/*.spec.ts']);
  });

  it('accepts custom spec patterns', () => {
    const config = configFor({ browserTestMatch: ['ui/**/*.spec.ts'], apiTestMatch: ['rest/**/*.spec.ts'] });

    expect(project(config, 'int-chromium').testMatch).toEqual(['ui/**/*.spec.ts']);
    expect(project(config, 'int-api').testMatch).toEqual(['rest/**/*.spec.ts']);
  });

  it('combines every selected environment with every configured browser', () => {
    process.env.TEST_ENV = 'int,abn';
    const config = configFor({ browsers: ['chromium', 'firefox'] });

    expect(projectNames(config)).toEqual([
      'int-chromium',
      'int-firefox',
      'int-api',
      'abn-chromium',
      'abn-firefox',
      'abn-api',
    ]);
  });

  it('runs all environments with TEST_ENV=all', () => {
    process.env.TEST_ENV = 'all';

    expect(projectNames(configFor())).toEqual([
      'int-chromium',
      'int-api',
      'abn-chromium',
      'abn-api',
      'prod-chromium',
      'prod-api',
    ]);
  });

  it('fails for an unknown environment', () => {
    process.env.TEST_ENV = 'qa';

    expect(() => configFor()).toThrow(/Unknown environment\(s\): qa/);
  });

  it('uses the device of the browser and passes the environment to the fixtures', () => {
    process.env.TEST_ENV = 'abn';
    const config = configFor({ browsers: ['firefox', 'mobile-safari'] });

    expect(use(config, 'abn-firefox').userAgent).toBe(browserDevices.firefox.userAgent);
    expect(use(config, 'abn-mobile-safari').isMobile).toBe(true);
    expect(use(config, 'abn-mobile-safari').environment).toBe(abn);
    // the api project needs no special device, but a browser for hybrid helpers: always desktop chromium
    expect(use(config, 'abn-api').userAgent).toBe(browserDevices.chromium.userAgent);
    expect(use(config, 'abn-api').environment).toBe(abn);
    expect(project(config, 'abn-api').metadata).toEqual({ environment: 'abn' });
  });
});

describe('defineCovaConfig – TEST_BROWSERS', () => {
  it('overrides the configured browsers', () => {
    process.env.TEST_BROWSERS = ' firefox , webkit ';

    expect(projectNames(configFor({ browsers: ['chromium'] }))).toEqual([
      'int-firefox',
      'int-webkit',
      'int-api',
    ]);
  });

  it('keeps the configured browsers when empty', () => {
    process.env.TEST_BROWSERS = ' , ';

    expect(projectNames(configFor({ browsers: ['webkit'] }))).toEqual(['int-webkit', 'int-api']);
  });

  it('fails for an unknown browser and lists the available ones', () => {
    process.env.TEST_BROWSERS = 'chromium,netscape,lynx';

    expect(() => configFor()).toThrow(
      `Unknown browser(s): netscape, lynx. Available: ${Object.keys(browserDevices).join(', ')}`,
    );
  });
});

describe('defineCovaConfig – base URLs', () => {
  it('sends browsers to the baseUrl and the api project to the apiUrl', () => {
    process.env.TEST_ENV = 'abn';
    const config = configFor();

    expect(use(config, 'abn-chromium').baseURL).toBe('https://abn.example.com');
    expect(use(config, 'abn-api').baseURL).toBe('https://api.abn.example.com');
  });

  it('falls back to the baseUrl when the environment has no apiUrl', () => {
    const config = configFor();

    expect(use(config, 'int-chromium').baseURL).toBe('https://int.example.com');
    expect(use(config, 'int-api').baseURL).toBe('https://int.example.com');
  });
});

describe('defineCovaConfig – retries and timeouts', () => {
  it('retries twice on CI and never locally', () => {
    expect(project(configFor(), 'int-chromium').retries).toBe(0);
    expect(configFor().forbidOnly).toBe(false);

    process.env.CI = 'true';
    const ci = configFor();
    expect(project(ci, 'int-chromium').retries).toBe(2);
    expect(project(ci, 'int-api').retries).toBe(2);
    expect(ci.forbidOnly).toBe(true);
    expect(ci.workers).toBe(4);
  });

  it.each(['', '  ', 'false', 'FALSE', 'False', '0'])('treats CI=%j as a local run', (value) => {
    process.env.CI = value;
    const config = configFor();

    expect(project(config, 'int-chromium').retries).toBe(0);
    expect(config.forbidOnly).toBe(false);
    expect(config.workers).toBeUndefined();
  });

  it.each(['1', 'yes', 'TRUE', 'gitlab'])('treats CI=%j as a CI run', (value) => {
    process.env.CI = value;

    expect(project(configFor(), 'int-chromium').retries).toBe(2);
  });

  it('uses the retries of the environment, also on CI', () => {
    process.env.TEST_ENV = 'abn';
    process.env.CI = 'true';

    expect(project(configFor(), 'abn-chromium').retries).toBe(1);
  });

  it('maps the timeouts of the environment', () => {
    process.env.TEST_ENV = 'abn';
    const config = configFor();

    expect(project(config, 'abn-chromium').timeout).toBe(60_000);
    expect(project(config, 'abn-chromium').expect).toEqual({ timeout: 7_000 });
    expect(use(config, 'abn-chromium')).toMatchObject({
      actionTimeout: 5_000,
      navigationTimeout: 20_000,
      cueTimeout: 7_000,
    });
  });

  it('leaves timeouts to Playwright when the environment sets none', () => {
    const config = configFor();

    expect(project(config, 'int-chromium').timeout).toBeUndefined();
    expect(project(config, 'int-chromium').expect).toBeUndefined();
    expect(use(config, 'int-chromium')).not.toHaveProperty('cueTimeout');
  });

  it('merges additional use and playwright options', () => {
    const config = configFor({ use: { locale: 'de-DE' }, playwright: { workers: 1 } });

    expect(config.use).toMatchObject({ locale: 'de-DE', screenshot: 'only-on-failure' });
    expect(config.workers).toBe(1);
    expect(config.testDir).toBe(path.resolve('/project', 'spec'));
  });
});

describe('defineCovaConfig – tag filters', () => {
  /** Mimics Playwright: `grep` / `grepInvert` are matched against the title followed by the tags. */
  function runs(projectConfig: ConfigProject, title: string, tags: string[]): boolean {
    const text = [title, ...tags].join(' ');
    const grep = projectConfig.grep as RegExp | undefined;
    const grepInvert = projectConfig.grepInvert as RegExp | undefined;
    return (grep === undefined || grep.test(text)) && !(grepInvert !== undefined && grepInvert.test(text));
  }

  it('sets no filter for an environment without tag restrictions', () => {
    const int = project(configFor(), 'int-chromium');

    expect(int.grep).toBeUndefined();
    expect(int.grepInvert).toBeUndefined();
  });

  it('turns onlyTags into grep and excludeTags into grepInvert', () => {
    process.env.TEST_ENV = 'prod';
    const config = configFor();

    for (const name of ['prod-chromium', 'prod-api']) {
      const prodProject = project(config, name);
      expect(prodProject.grep).toBeInstanceOf(RegExp);
      expect(prodProject.grepInvert).toBeInstanceOf(RegExp);
      expect(runs(prodProject, 'shows the balance', ['@prod-safe'])).toBe(true);
      expect(runs(prodProject, 'shows the balance', ['@smoke'])).toBe(false);
      expect(runs(prodProject, 'deletes an account', ['@prod-safe', '@destructive'])).toBe(false);
    }
  });

  it('matches whole tags only', () => {
    const config = defineCovaConfig({
      environments: [
        defineEnvironment({
          ai: 'auto',
          name: 'int',
          baseUrl: 'https://int.example.com',
          onlyTags: ['@smoke', '@a.b'],
          excludeTags: ['@slow'],
        }),
      ],
      rootDir: '/project',
    });
    const intProject = project(config, 'int-chromium');

    expect(runs(intProject, 'logs in', ['@smoke'])).toBe(true);
    expect(runs(intProject, 'logs in', ['@smoke-extended'])).toBe(false);
    expect(runs(intProject, 'logs in', ['@smoke_extended'])).toBe(false);
    expect(runs(intProject, 'logs in', ['@a.b'])).toBe(true);
    // regex special characters in tags are escaped
    expect(runs(intProject, 'logs in', ['@axb'])).toBe(false);
    expect(runs(intProject, 'logs in', ['@smoke', '@slow'])).toBe(false);
    expect(runs(intProject, 'logs in', ['@smoke', '@slower'])).toBe(true);
  });

  it('does not match a tag that is only the end of another word or tag', () => {
    const config = defineCovaConfig({
      environments: [
        defineEnvironment({
          ai: 'auto',
          name: 'int',
          baseUrl: 'https://int.example.com',
          onlyTags: ['@smoke'],
          excludeTags: ['@slow'],
        }),
      ],
      rootDir: '/project',
    });
    const intProject = project(config, 'int-chromium');

    expect(runs(intProject, 'logs in', ['x@smoke'])).toBe(false);
    expect(runs(intProject, 'logs in', ['@@smoke'])).toBe(false);
    expect(runs(intProject, 'logs in', ['pre-@smoke'])).toBe(false);
    expect(runs(intProject, 'logs in (@smoke)', [])).toBe(true);
    expect(runs(intProject, 'logs in', ['@smoke', 'very@slow'])).toBe(true);
    expect(runs(intProject, 'logs in', ['@smoke', '@slow'])).toBe(false);
  });

  it('agrees with the tag guard of the fixtures', () => {
    process.env.TEST_ENV = 'all';
    const config = configFor();
    const cases = [
      [],
      ['@smoke'],
      ['@prod-safe'],
      ['@destructive'],
      ['@prod-safe', '@destructive'],
      ['@regression', '@prod-safe'],
      ['@prod-safe-ish'],
    ];

    for (const environment of [int, abn, prod] as EnvironmentDefinition[]) {
      for (const tags of cases) {
        expect(
          runs(project(config, `${environment.name}-chromium`), 'does something', tags),
          `${environment.name} ${tags.join(' ')}`,
        ).toBe(tagRestriction(tags, environment) === undefined);
      }
    }
  });
});

describe('defineCovaConfig – .env files', () => {
  const PREFIX = 'COVA_UNIT_DOTENV_';
  let rootDir: string;

  beforeAll(() => {
    rootDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-dotenv-'));
    fs.writeFileSync(
      path.join(rootDir, '.env.int'),
      [`${PREFIX}SHARED=from-int`, `${PREFIX}PRESET=from-int`, `${PREFIX}INT_ONLY=int`].join('\n'),
    );
    fs.writeFileSync(
      path.join(rootDir, '.env'),
      [`${PREFIX}SHARED=from-dotenv`, `${PREFIX}PRESET=from-dotenv`, `${PREFIX}BASE_ONLY=base`].join('\n'),
    );
    fs.writeFileSync(path.join(rootDir, '.env.abn'), `${PREFIX}ABN_ONLY=abn`);
  });

  afterAll(() => {
    fs.rmSync(rootDir, { recursive: true, force: true });
  });

  afterEach(() => {
    for (const name of Object.keys(process.env).filter((key) => key.startsWith(PREFIX))) {
      delete process.env[name];
    }
  });

  it('loads .env.<env> before .env, and variables already set win', () => {
    process.env[`${PREFIX}PRESET`] = 'from-ci';

    defineCovaConfig({ environments, rootDir });

    expect(process.env[`${PREFIX}SHARED`]).toBe('from-int');
    expect(process.env[`${PREFIX}INT_ONLY`]).toBe('int');
    expect(process.env[`${PREFIX}BASE_ONLY`]).toBe('base');
    expect(process.env[`${PREFIX}PRESET`]).toBe('from-ci');
  });

  it('loads only the files of the selected environments', () => {
    process.env.TEST_ENV = 'abn';

    defineCovaConfig({ environments, rootDir });

    expect(process.env[`${PREFIX}ABN_ONLY`]).toBe('abn');
    expect(process.env[`${PREFIX}INT_ONLY`]).toBeUndefined();
    expect(process.env[`${PREFIX}SHARED`]).toBe('from-dotenv');
  });

  it('works without any .env file', () => {
    const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-no-dotenv-'));
    try {
      expect(() => defineCovaConfig({ environments, rootDir: empty })).not.toThrow();
    } finally {
      fs.rmSync(empty, { recursive: true, force: true });
    }
  });
});

describe('defineCovaConfig – secrets', () => {
  it('records no traces and videos on shared stages and production', () => {
    process.env.TEST_ENV = 'shared,prod,int';
    const shared = defineEnvironment({ ai: 'ask', name: 'shared', baseUrl: 'https://shared.example.com' });
    const config = configFor({ environments: [shared, prod, int] });
    expect(use(config, 'shared-chromium')).toMatchObject({ trace: 'off', video: 'off' });
    expect(use(config, 'prod-api')).toMatchObject({ trace: 'off', video: 'off' });
    expect(use(config, 'int-chromium').trace).toBeUndefined();
    expect(config.use).toMatchObject({ trace: 'on-first-retry' });
  });

  it('never writes a password into the options of a reporter, only the name of a variable', () => {
    const open = defineEnvironment({
      ai: 'auto',
      name: 'open',
      baseUrl: 'https://open.example.com',
      credentials: {
        pat: { username: 'pat', password: plaintext('sesame-open', { reason: 'public demo password' }) },
      },
    });
    const config = configFor({ environments: [open] });
    expect(JSON.stringify(config.reporter)).not.toContain('sesame-open');
    expect(process.env.COVA_PLAINTEXT_1).toBe('sesame-open');
    expect(JSON.stringify(config.reporter!.at(-1))).toContain('ResultRedactor');
    expect(JSON.stringify(config.reporter!.at(-1))).toContain('COVA_PLAINTEXT_1');
  });
});
