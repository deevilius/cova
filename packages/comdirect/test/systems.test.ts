import {
  describeEnvironments,
  environmentNames,
  everyEnvironment,
  findEnvironment,
  suggestedEnvironments,
  listSecrets,
} from '@comdirect-qa/cova-core';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { addressBook, comdirectEnvironments, systems, systemUrl } from '../src';

const book = (variables: Record<string, string> = {}) => addressBook((name) => variables[name]);

describe('addressBook', () => {
  it('fills the environment into the pattern of the system', () => {
    const address = book({ PROTRADER_URL: 'https://trader.{env}.example.com/' });
    expect(address('protrader', 'test21')).toBe('https://trader.test21.example.com/');
    expect(address('comdirect-web', 'dev07')).toBe('https://comdirect-web.dev07.placeholder.invalid/');
  });

  it('prefers a single exception', () => {
    const address = book({
      PROTRADER_URL: 'https://trader.{env}.example.com/',
      COMDIRECT_URL_EXCEPTIONS: 'protrader:test19=https://old.example.com/',
    });
    expect(address('protrader', 'test19')).toBe('https://old.example.com/');
    expect(address('protrader', 'test00')).toBe('https://trader.test00.example.com/');
  });

  it('names the variable with a mistake, not its value', () => {
    expect(() => book({ PROTRADER_URL: 'https://internal/' })('protrader', 'test00')).toThrow(
      /^PROTRADER_URL must contain \{env\}/,
    );
    expect(() => book({ COMDIRECT_URL_EXCEPTIONS: 'shop:test19=https://a.example/' })).toThrow(
      /^COMDIRECT_URL_EXCEPTIONS: unknown system "shop", known: comdirect-web/,
    );
    expect(() => book({ COMDIRECT_URL_EXCEPTIONS: 'internal' })).toThrow(
      /^COMDIRECT_URL_EXCEPTIONS: entry 1/,
    );
    expect(() => book()('unknown' as never, 'test00')).toThrow(
      /Known: comdirect-web, comdirect-api, protrader/,
    );
  });
});

describe('systemUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('reads the pattern from the environment', () => {
    vi.stubEnv(systems['comdirect-api'], 'https://api.{env}.example.com/');
    vi.stubEnv('COMDIRECT_URL_EXCEPTIONS', 'comdirect-api:test01=https://one.example.com/');
    expect(systemUrl('comdirect-api', 'test00')).toBe('https://api.test00.example.com/');
  });
});

describe('comdirectEnvironments', () => {
  const environments = comdirectEnvironments({
    system: 'protrader',
    roles: ['investor'],
    settings: ({ stage }) => (stage === 'dev' ? { ai: 'ask', retries: 2 } : {}),
    setting: (name) => ({ COVA_TEAM: '21', COVA_DEVELOPER: '07' })[name],
  });

  it('lists the shared environments, where agents ask before they click', () => {
    expect(environments.map(({ name, ai }) => [name, ai])).toEqual([
      ['test00', 'ask'],
      ['test19', 'ask'],
    ]);
    expect(describeEnvironments(environments)).toBe('test00, test19, devxx, featxx, testxx, all');
  });

  it('suggests the environments of the own team and developer', () => {
    const suggested = (setting?: (name: string) => string | undefined) =>
      suggestedEnvironments(
        comdirectEnvironments({ system: 'protrader', roles: [], setting: setting ?? (() => undefined) }),
      ).map(({ name }) => name);
    expect(suggestedEnvironments(environments).map(({ name }) => name)).toEqual([
      'feat07',
      'dev21',
      'test21',
      'test00',
      'test19',
    ]);
    expect(suggested()).toEqual(['test00', 'test19']);
    expect(suggested((name) => (name === 'COVA_TEAM' ? '19' : undefined))).toEqual([
      'dev19',
      'test00',
      'test19',
    ]);
    expect(() => suggested((name) => (name === 'COVA_TEAM' ? '7' : undefined))).toThrow(
      'COVA_TEAM must be two digits, e.g. 21',
    );
  });

  it('creates any other environment with its own customers and the API of the same number', () => {
    const test21 = findEnvironment(environments, 'test21')!;
    expect(test21).toMatchObject({
      name: 'test21',
      ai: 'auto',
      production: false,
      baseUrl: 'https://protrader.test21.placeholder.invalid/',
      apiUrl: 'https://comdirect-api.test21.placeholder.invalid/',
    });
    expect(listSecrets(test21).map(({ variable }) => variable)).toEqual([
      'TEST21_INVESTOR_USERNAME',
      'TEST21_INVESTOR_PASSWORD',
    ]);
    expect(findEnvironment(environments, 'dev07')).toMatchObject({ ai: 'ask', retries: 2 });
  });

  it('knows dev, feat and test with two digits, and no production', () => {
    expect(environmentNames(environments)).toHaveLength(300);
    for (const name of ['test', 'test2', 'test100', 'prod', 'prod01']) {
      expect(findEnvironment(environments, name)).toBeUndefined();
    }
    expect(everyEnvironment(environments).some(({ production }) => production)).toBe(false);
  });
});
