import { listSecrets, secret } from '@comdirect-qa/cova-core';
import { describe, expect, it } from 'vitest';

import {
  comdirectEnvironment,
  credentialVariable,
  germanIban,
  isin,
  isValidIban,
  isValidIsin,
  isValidWkn,
  testCustomers,
  wkn,
} from '../src';

describe('comdirectEnvironment', () => {
  const database = { connectString: 'db.invalid:1521/X', user: 'u', password: secret('X_DB_PASSWORD') };

  it('sets the AI access per stage: auto on dev/feat/test, blocked on prod', () => {
    const level = (stage: 'dev' | 'feat' | 'test' | 'prod') =>
      comdirectEnvironment({ stage, baseUrl: `https://web.${stage}.placeholder.invalid/` }).ai;
    expect([level('dev'), level('feat'), level('test'), level('prod')]).toEqual([
      'auto',
      'auto',
      'auto',
      'blocked',
    ]);
  });

  it('lets a stage be stricter, but never opens production to AI agents', () => {
    expect(
      comdirectEnvironment({ stage: 'dev', baseUrl: 'https://web.dev.placeholder.invalid/', ai: 'ask' }).ai,
    ).toBe('ask');
    expect(() =>
      comdirectEnvironment({ stage: 'prod', baseUrl: 'https://web.prod.placeholder.invalid/', ai: 'auto' }),
    ).toThrowError(/ai: 'blocked'/);
  });

  it('applies the production guard rails, which cannot be switched off', () => {
    const prod = comdirectEnvironment({
      stage: 'prod',
      baseUrl: 'https://web.prod.placeholder.invalid/',
      excludeTags: ['@slow'],
      databases: { main: { ...database, readOnly: false } },
    });
    expect(prod.name).toBe('prod');
    expect(prod.onlyTags).toEqual(['@prod-safe']);
    expect(prod.excludeTags).toEqual(['@destructive', '@next', '@slow']);
    expect(prod.databases.main?.readOnly).toBe(true);
    expect(prod.production).toBe(true);
    expect(prod.accessibility.standard).toBe('wcag21aa');
  });

  it('leaves test stages without production guard rails and applies stage timeouts', () => {
    const testStage = comdirectEnvironment({
      stage: 'test',
      baseUrl: 'https://web.test.placeholder.invalid/',
      timeouts: { test: 90_000 },
      databases: { main: database },
    });
    expect(testStage.onlyTags).toEqual([]);
    expect(testStage.excludeTags).toEqual(['@outgoing']);
    expect(testStage.databases.main?.readOnly).toBe(false);
    expect(testStage.timeouts).toMatchObject({ test: 90_000, navigation: 30_000 });
  });
});

describe('release tags', () => {
  const excluded = (stage: 'dev' | 'feat' | 'test', name: string) =>
    comdirectEnvironment({ stage, name, baseUrl: 'https://web.placeholder.invalid/' }).excludeTags;

  it('keeps tests of the coming release away from test19, and outgoing ones from everywhere else', () => {
    expect(excluded('test', 'test19')).toEqual(['@next']);
    for (const [stage, name] of [
      ['test', 'test00'],
      ['test', 'test21'],
      ['dev', 'dev19'],
      ['feat', 'feat19'],
    ] as const) {
      expect(excluded(stage, name)).toEqual(['@outgoing']);
    }
  });
});

describe('test customers', () => {
  it('follows the naming convention of secrets', () => {
    expect(credentialVariable('test', 'investor', 'password')).toBe('TEST_INVESTOR_PASSWORD');
    const environment = comdirectEnvironment({
      stage: 'feat',
      baseUrl: 'https://web.feat.placeholder.invalid/',
      credentials: testCustomers('feat', ['customer']),
    });
    expect(listSecrets(environment).map((secret) => secret.variable)).toEqual([
      'FEAT_CUSTOMER_USERNAME',
      'FEAT_CUSTOMER_PASSWORD',
    ]);
  });
});

describe('banking test data', () => {
  it('creates valid German IBANs', () => {
    expect(germanIban('37040044', '532013000')).toBe('DE89370400440532013000'); // well-known example IBAN
    for (let i = 0; i < 50; i++) {
      const iban = germanIban();
      expect(iban).toMatch(/^DE\d{20}$/);
      expect(isValidIban(iban)).toBe(true);
    }
    expect(isValidIban('DE89370400440532013001')).toBe(false);
  });

  it('creates valid ISINs and WKNs', () => {
    expect(isin('US', '037833100')).toBe('US0378331005'); // well-known example ISIN
    expect(isValidIsin('DE0005140008')).toBe(true);
    for (let i = 0; i < 50; i++) {
      expect(isValidIsin(isin())).toBe(true);
      expect(isValidWkn(wkn())).toBe(true);
    }
    expect(isValidIsin('DE0005140009')).toBe(false);
  });
});
