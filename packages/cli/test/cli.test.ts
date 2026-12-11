import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { init } from '../src/commands/init';
import { newEnvironment, registerEnvironment } from '../src/commands/newEnvironment';
import { newSpec } from '../src/commands/newSpec';
import { findPlaceholders } from '../src/commands/doctor';
import { playwrightInvocation } from '../src/commands/run';
import { workstationChecks } from '../src/commands/setup';
import { main } from '../src/cli';
import { CliError } from '../src/output';
import { identifier, secretPrefix } from '../src/project';

let dir: string;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voight-cli-'));
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

const read = (file: string) => fs.readFileSync(path.join(dir, file), 'utf8');

describe('voight init', () => {
  it('scaffolds a complete project', () => {
    const files = init({
      dir,
      name: 'shop-tests',
      baseUrl: 'https://shop.test/',
      apiUrl: 'https://api.shop.test/',
    });

    expect(files).toEqual(
      expect.arrayContaining([
        'package.json',
        'playwright.config.ts',
        'environments/index.ts',
        'environments/local.ts',
        'spec/web/home.spec.ts',
        'spec/api/health.spec.ts',
        'spec/web/accessibility.spec.ts',
      ]),
    );
    expect(JSON.parse(read('package.json')).name).toBe('shop-tests');
    expect(read('environments/local.ts')).toContain(`apiUrl: 'https://api.shop.test/'`);
  });

  it('refuses to overwrite a non-empty directory and invalid input', () => {
    fs.writeFileSync(path.join(dir, 'keep.txt'), '');
    expect(() => init({ dir })).toThrowError(CliError);
    expect(() => init({ dir, force: true, name: 'Shop Tests' })).toThrow(/valid npm package name/);
    expect(() => init({ dir, force: true, name: 'shop', baseUrl: 'shop.test' })).toThrow(
      /absolute http\(s\) URL/,
    );
  });
});

describe('voight new env', () => {
  beforeEach(() => init({ dir, name: 'shop-tests' }));

  it('creates, registers and documents a new environment', () => {
    newEnvironment(dir, { name: 'staging-eu', baseUrl: 'https://staging.shop.test/', withDatabase: true });

    expect(read('environments/staging-eu.ts')).toContain(`secret('STAGING_EU_DB_PASSWORD')`);
    expect(read('environments/index.ts')).toContain(`import stagingEu from './staging-eu';`);
    expect(read('environments/index.ts')).toContain('export const environments = [local, stagingEu];');
    expect(read('.env.example')).toContain('STAGING_EU_DB_CONNECT_STRING=');
  });

  it('does not register an environment twice', () => {
    newEnvironment(dir, { name: 'qa', baseUrl: 'https://qa.shop.test/' });
    expect(registerEnvironment(path.join(dir, 'environments/index.ts'), 'qa')).toBe(false);
    expect(() => newEnvironment(dir, { name: 'qa', baseUrl: 'https://qa.shop.test/' })).toThrow(
      /already exists/,
    );
  });

  it('validates the name', () => {
    expect(() => newEnvironment(dir, { name: 'Staging EU', baseUrl: 'https://x.test/' })).toThrow(
      /lowercase/,
    );
  });
});

describe('registerEnvironment', () => {
  it('keeps multi-line arrays readable', () => {
    const index = path.join(dir, 'index.ts');
    fs.writeFileSync(
      index,
      `import local from './local';\nimport prod from './prod';\n\nexport const environments = [\n  local,\n  prod,\n];\n`,
    );

    registerEnvironment(index, 'staging');

    expect(fs.readFileSync(index, 'utf8')).toBe(
      `import local from './local';\nimport prod from './prod';\nimport staging from './staging';\n\nexport const environments = [\n  local,\n  prod,\n  staging,\n];\n`,
    );
  });
});

describe('voight new spec', () => {
  it('creates specs of every kind in the matching directory', () => {
    expect(newSpec(dir, 'db', 'orders')).toBe(path.join(dir, 'spec', 'db', 'orders.spec.ts'));
    expect(newSpec(dir, 'a11y', 'checkout')).toBe(path.join(dir, 'spec', 'web', 'checkout.spec.ts'));
    expect(read('spec/web/checkout.spec.ts')).toContain('EnsureAccessible.page');
    expect(() => newSpec(dir, 'ui', 'x')).toThrow(/Unknown spec kind/);
  });
});

describe('voight run', () => {
  it('translates options into Playwright arguments and variables', () => {
    expect(
      playwrightInvocation({
        env: 'staging,prod',
        browsers: 'chromium,firefox',
        tags: ['@smoke,a11y'],
        excludeTags: ['@destructive'],
        extraArgs: ['--headed'],
      }),
    ).toEqual({
      args: [
        'test',
        '--grep',
        '@smoke(?![\\w-])|@a11y(?![\\w-])',
        '--grep-invert',
        '@destructive(?![\\w-])',
        '--headed',
      ],
      env: { TEST_ENV: 'staging,prod', TEST_BROWSERS: 'chromium,firefox' },
    });
  });
});

describe('main', () => {
  it('prints the version and help', async () => {
    expect(await main(['--version'])).toBe(0);
    expect(await main([])).toBe(0);
    expect(console.log).toHaveBeenCalledWith(expect.stringContaining('new spec'));
  });

  it('rejects unknown commands', async () => {
    await expect(main(['deploy'])).rejects.toThrow(/Unknown command "deploy"/);
  });
});

describe('naming helpers', () => {
  it('derives secret prefixes and identifiers', () => {
    expect(secretPrefix('staging-eu')).toBe('STAGING_EU');
    expect(identifier('staging-eu')).toBe('stagingEu');
    expect(identifier('2nd')).toBe('env2nd');
  });
});

describe('findPlaceholders', () => {
  const base = {
    name: 'int',
    headers: {},
    timeouts: {},
    excludeTags: [],
    onlyTags: [],
    features: {},
    vars: {},
  };

  it('reports placeholder addresses', async () => {
    const { defineEnvironment } = await import('@comdirect-qa/voight-core');
    const environment = defineEnvironment({
      ...base,
      baseUrl: 'https://web.int.placeholder.invalid/',
      apiUrl: 'https://api.example.com/',
      databases: {
        core: {
          connectString: '<host>:1521/<service>',
          user: 'u',
          password: { $secret: 'CORE_DB_PASSWORD' },
        },
      },
    });
    expect(findPlaceholders(environment)).toEqual([
      'baseUrl (https://web.int.placeholder.invalid/)',
      'databases.core.connectString (<host>:1521/<service>)',
    ]);
  });

  it('accepts real addresses', async () => {
    const { defineEnvironment } = await import('@comdirect-qa/voight-core');
    expect(
      findPlaceholders(defineEnvironment({ ...base, baseUrl: 'https://demo.playwright.dev/todomvc/' })),
    ).toEqual([]);
  });
});

describe('workstationChecks', () => {
  const facts = {
    nodeVersion: '24.11.0',
    npmRegistry: 'https://nexus.corp.example/repository/npm-group/',
    scopeRegistry: 'https://nexus.corp.example/repository/npm-hosted/',
    scope: '@comdirect-qa',
    env: { HTTPS_PROXY: 'http://user:pw@proxy.corp.example:8080' },
    playwrightBrowsers: ['chromium'],
    gitRemote: 'https://bitbucket.corp.example/scm/qa/voight.git',
  };
  const statuses = (checks: Array<{ status: string }>) => checks.map((check) => check.status);

  it('accepts a corporate setup and hides proxy credentials', () => {
    const checks = workstationChecks(facts);
    expect(statuses(checks).filter((status) => status === 'fail')).toEqual([]);
    expect(checks.map((check) => check.message).join('\n')).not.toContain('pw@');
  });

  it('flags the public registry, missing browsers and public Git hosts', () => {
    const checks = workstationChecks({
      ...facts,
      npmRegistry: 'https://registry.npmjs.org/',
      scopeRegistry: undefined,
      playwrightBrowsers: [],
      gitRemote: 'https://github.com/someone/voight.git',
      env: { NODE_EXTRA_CA_CERTS: path.join(dir, 'missing.pem') },
    });
    const text = checks.map((check) => `${check.status} ${check.message}`).join('\n');
    expect(text).toMatch(/warn npm registry .*public/);
    expect(text).toMatch(/warn no registry configured for @comdirect-qa/);
    expect(text).toMatch(/fail no Playwright browsers/);
    expect(text).toMatch(/fail NODE_EXTRA_CA_CERTS points to a missing file/);
    expect(text).toMatch(/warn Git remote points to a public host/);
  });
});
