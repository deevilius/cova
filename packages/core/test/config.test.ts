import { describe, expect, it } from 'vitest';

import {
  defineEnvironment,
  InvalidEnvironmentError,
  listPlaintextValues,
  listSecrets,
  tagRestriction,
  MissingSecretError,
  plaintext,
  resolveEnvironment,
  secret,
  selectEnvironments,
} from '../src/config';
import { resolveRelativeTo } from '../src/screenplay/abilities/UseEnvironment';

const staging = defineEnvironment({
  ai: 'auto',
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
  ai: 'blocked',
  name: 'prod',
  baseUrl: 'https://example.com',
  excludeTags: ['@destructive'],
  production: true,
  onlyTags: ['@prod-safe'],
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
      defineEnvironment({
        ai: 'auto',
        name: 'Staging EU',
        baseUrl: 'not a url',
        excludeTags: ['destructive'],
      } as never),
    ).toThrowError(InvalidEnvironmentError);

    try {
      defineEnvironment({ ai: 'auto', name: 'Staging EU', baseUrl: 'not a url' } as never);
    } catch (error) {
      expect((error as Error).message).toContain('name');
      expect((error as Error).message).toContain('baseUrl');
    }
  });

  it('rejects unknown keys to catch typos', () => {
    expect(() =>
      defineEnvironment({ ai: 'auto', name: 'x', baseUrl: 'https://x.test', baseUlr: 'oops' } as never),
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
        ai: 'auto',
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
    ai: 'blocked',
    name: 'prod',
    baseUrl: 'https://example.com',
    production: true,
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

describe('plaintext passwords', () => {
  const base = { name: 'demo', baseUrl: 'https://demo.example.com' };

  it('rejects passwords that are not secrets', () => {
    expect(() =>
      defineEnvironment({
        ai: 'auto',
        ...base,
        credentials: { admin: { username: 'admin', password: 'password123' as never } },
      }),
    ).toThrowError(/Must be secret[\s\S]*credentials\.admin\.password/);
    expect(() =>
      defineEnvironment({
        ai: 'auto',
        ...base,
        databases: { main: { connectString: 'db:1521/X', user: 'u', password: 'p' as never } },
      }),
    ).toThrowError(InvalidEnvironmentError);
  });

  it('accepts explicit plaintext values with a reason and resolves them', () => {
    const environment = defineEnvironment({
      ai: 'auto',
      ...base,
      credentials: {
        admin: { username: 'admin', password: plaintext('password123', { reason: 'public demo' }) },
      },
    });
    expect(resolveEnvironment(environment, {}).credentials.admin?.password).toBe('password123');
    expect(listSecrets(environment)).toEqual([]);
    expect(listPlaintextValues(environment)).toEqual([
      { path: 'credentials.admin.password', value: 'password123', reason: 'public demo' },
    ]);
  });

  it('requires a reason for plaintext values', () => {
    expect(() =>
      defineEnvironment({
        ai: 'auto',
        ...base,
        credentials: { admin: { username: 'admin', password: plaintext('pw', { reason: '' }) } },
      }),
    ).toThrowError(InvalidEnvironmentError);
  });
});

describe('production environments', () => {
  const database = { connectString: 'db:1521/X', user: 'u', password: secret('PROD_DB_PASSWORD') };

  it('require an allowlist of tags', () => {
    expect(() =>
      defineEnvironment({ ai: 'blocked', name: 'live', baseUrl: 'https://example.com', production: true }),
    ).toThrowError(/Production environments must restrict[\s\S]*onlyTags/);
  });

  it('make all databases read-only', () => {
    const environment = defineEnvironment({
      ai: 'blocked',
      name: 'live',
      baseUrl: 'https://example.com',
      production: true,
      onlyTags: ['@prod-safe'],
      databases: { main: { ...database, readOnly: false }, reporting: database },
    });
    expect(environment.databases.main?.readOnly).toBe(true);
    expect(environment.databases.reporting?.readOnly).toBe(true);
  });

  it.each(['prod', 'production', 'prd', 'live', 'prod-eu'])(
    'are required for environments named like production (%s)',
    (name) => {
      expect(() => defineEnvironment({ ai: 'auto', name, baseUrl: 'https://example.com' })).toThrowError(
        /looks like a production environment[\s\S]*production: true/,
      );
    },
  );

  it('do not mistake similar names for production', () => {
    for (const name of ['product-search', 'preprod', 'livestream', 'staging']) {
      expect(defineEnvironment({ ai: 'auto', name, baseUrl: 'https://example.com' }).production).toBe(false);
    }
  });

  it('leave other environments alone', () => {
    const environment = defineEnvironment({
      ai: 'auto',
      name: 'int',
      baseUrl: 'https://example.com',
      databases: { main: database },
    });
    expect(environment.production).toBe(false);
    expect(environment.databases.main?.readOnly).toBe(false);
  });
});
