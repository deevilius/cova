import { describe, expect, it } from 'vitest';

import {
  defineEnvironment,
  InvalidEnvironmentError,
  listSecrets,
  tagRestriction,
  MissingSecretError,
  resolveEnvironment,
  secret,
  selectEnvironments,
} from '../src/config';
import { resolveRelativeTo } from '../src/screenplay/abilities/UseEnvironment';

const staging = defineEnvironment({
  name: 'staging',
  baseUrl: 'https://staging.example.com',
  apiUrl: 'https://api.staging.example.com',
  credentials: { admin: { username: 'admin', password: secret('STAGING_ADMIN_PASSWORD') } },
  databases: {
    main: {
      connectString: 'db:1521/FREEPDB1',
      user: 'app',
      password: secret('STAGING_DB_PASSWORD'),
      readOnly: true,
    },
  },
});
const prod = defineEnvironment({
  name: 'prod',
  baseUrl: 'https://example.com',
  excludeTags: ['@destructive'],
});

describe('defineEnvironment', () => {
  it('applies defaults', () => {
    expect(prod.credentials).toEqual({});
    expect(prod.databases).toEqual({});
    expect(staging.databases.main.poolMax).toBe(4);
    expect(staging.databases.main.readOnly).toBe(true);
  });

  it('reports all problems in a readable way', () => {
    expect(() =>
      defineEnvironment({ name: 'Staging EU', baseUrl: 'not a url', excludeTags: ['destructive'] } as never),
    ).toThrowError(InvalidEnvironmentError);

    try {
      defineEnvironment({ name: 'Staging EU', baseUrl: 'not a url' } as never);
    } catch (error) {
      expect((error as Error).message).toContain('name');
      expect((error as Error).message).toContain('baseUrl');
    }
  });

  it('rejects unknown keys to catch typos', () => {
    expect(() =>
      defineEnvironment({ name: 'x', baseUrl: 'https://x.test', baseUlr: 'oops' } as never),
    ).toThrow(/baseUlr/);
  });
});

describe('resolveEnvironment', () => {
  it('resolves secrets lazily from the given source', () => {
    const env = resolveEnvironment(staging, { STAGING_ADMIN_PASSWORD: 's3cret' });

    expect(env.credentials.admin.username).toBe('admin');
    expect(env.credentials.admin.password).toBe('s3cret');
    expect(env.apiBaseUrl).toBe('https://api.staging.example.com');
  });

  it('fails with a helpful message only when a missing secret is used', () => {
    const env = resolveEnvironment(staging, {});

    expect(env.databases.main.user).toBe('app');
    expect(() => env.databases.main.password).toThrowError(MissingSecretError);
    expect(() => env.databases.main.password).toThrow(
      /STAGING_DB_PASSWORD.*databases\.main\.password.*\.env\.staging/,
    );
  });

  it('falls back to baseUrl when there is no apiUrl', () => {
    expect(resolveEnvironment(prod, {}).apiBaseUrl).toBe('https://example.com');
  });

  it('supports optional secrets', () => {
    const env = resolveEnvironment(
      defineEnvironment({
        name: 'dev',
        baseUrl: 'https://dev.test',
        headers: { 'X-Api-Key': secret('DEV_KEY', { optional: true }) },
      }),
      {},
    );
    expect(env.headers['X-Api-Key']).toBeUndefined();
  });
});

describe('selectEnvironments', () => {
  const all = [staging, prod];

  it('defaults to the first environment', () => {
    expect(selectEnvironments(all, undefined)).toEqual([staging]);
  });

  it('selects a comma-separated list or all', () => {
    expect(selectEnvironments(all, 'prod, staging').map((e) => e.name)).toEqual(['staging', 'prod']);
    expect(selectEnvironments(all, 'all')).toHaveLength(2);
  });

  it('rejects unknown environments', () => {
    expect(() => selectEnvironments(all, 'qa')).toThrow(
      'Unknown environment(s): qa. Available: staging, prod, all',
    );
  });
});

describe('resolveRelativeTo', () => {
  it('resolves paths relative to the base URL, including its path', () => {
    expect(resolveRelativeTo('https://example.com/app', '/login')).toBe('https://example.com/app/login');
    expect(resolveRelativeTo('https://example.com/app/', 'login?x=1')).toBe(
      'https://example.com/app/login?x=1',
    );
    expect(resolveRelativeTo('https://example.com/app/', '/')).toBe('https://example.com/app/');
    expect(resolveRelativeTo('https://example.com/app/', 'https://other.test/x')).toBe(
      'https://other.test/x',
    );
  });
});

describe('listSecrets', () => {
  it('lists every secret reference with its path', () => {
    expect(listSecrets(staging)).toEqual([
      { path: 'credentials.admin.password', variable: 'STAGING_ADMIN_PASSWORD', optional: false },
      { path: 'databases.main.password', variable: 'STAGING_DB_PASSWORD', optional: false },
    ]);
  });
});

describe('tagRestriction', () => {
  const prodEnv = defineEnvironment({
    name: 'prod',
    baseUrl: 'https://example.com',
    onlyTags: ['@prod-safe'],
    excludeTags: ['@destructive'],
  });

  it('allows only allow-listed tests', () => {
    expect(tagRestriction(['@smoke', '@prod-safe'], prodEnv)).toBeUndefined();
    expect(tagRestriction(['@smoke'], prodEnv)).toBe('environment "prod" only runs tests tagged @prod-safe');
    expect(tagRestriction([], prodEnv)).toBeDefined();
  });

  it('lets exclusions win over the allowlist', () => {
    expect(tagRestriction(['@prod-safe', '@destructive'], prodEnv)).toBe(
      'tests tagged @destructive are excluded in environment "prod"',
    );
  });

  it('allows everything without restrictions', () => {
    expect(tagRestriction(['@anything'], { name: 'int', onlyTags: [], excludeTags: [] })).toBeUndefined();
  });
});
