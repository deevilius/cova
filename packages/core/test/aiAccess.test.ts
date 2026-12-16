import { describe, expect, it } from 'vitest';

import {
  aiAccessFor,
  defineEnvironment,
  InvalidEnvironmentError,
  type ProjectEnvironment,
  suggestedAiAccess,
} from '../src/config';

describe('the ai level of an environment', () => {
  it('is required', () => {
    expect(() =>
      defineEnvironment({ name: 'int', baseUrl: 'https://int.example.com' } as never),
    ).toThrowError(/Set ai: 'auto' \| 'ask' \| 'blocked'[\s\S]*at ai/);
  });

  it('accepts only auto, ask or blocked', () => {
    expect(() =>
      defineEnvironment({ name: 'int', baseUrl: 'https://int.example.com', ai: 'always' as never }),
    ).toThrowError(/ai must be 'auto', 'ask' or 'blocked'/);
  });

  it('must be blocked in production', () => {
    for (const ai of ['auto', 'ask'] as const) {
      expect(() =>
        defineEnvironment({
          name: 'prod',
          baseUrl: 'https://example.com',
          production: true,
          onlyTags: ['@prod-safe'],
          ai,
        }),
      ).toThrowError(InvalidEnvironmentError);
    }
    expect(
      defineEnvironment({
        name: 'prod',
        baseUrl: 'https://example.com',
        production: true,
        onlyTags: ['@prod-safe'],
        ai: 'blocked',
      }).ai,
    ).toBe('blocked');
  });
});

describe('suggestedAiAccess', () => {
  it.each([
    ['local', 'auto'],
    ['dev', 'auto'],
    ['dev2', 'auto'],
    ['feat-login', 'auto'],
    ['feature-depot', 'auto'],
    ['test', 'auto'],
    ['test-eu', 'auto'],
    ['int', 'ask'],
    ['abn', 'ask'],
    ['staging', 'ask'],
    ['device', 'ask'],
    ['prod', 'blocked'],
    ['prod-eu', 'blocked'],
    ['live', 'blocked'],
  ])('suggests %s → %s', (name, level) => {
    expect(suggestedAiAccess(name)).toBe(level);
  });
});

describe('aiAccessFor', () => {
  const env = (name: string, ai: 'auto' | 'ask' | 'blocked', baseUrl: string, apiUrl?: string) =>
    defineEnvironment({
      name,
      ai,
      baseUrl,
      apiUrl,
      ...(ai === 'blocked' ? { production: true, onlyTags: ['@prod-safe'] } : {}),
    });

  const environments: ProjectEnvironment[] = [
    {
      project: 'shop',
      environment: env('dev', 'auto', 'https://dev.shop.example/', 'https://api.dev.shop.example/'),
    },
    { project: 'shop', environment: env('abn', 'ask', 'https://abn.shop.example/') },
    { project: 'shop', environment: env('prod', 'blocked', 'https://www.shop.example/banking') },
    { project: 'other', environment: env('test', 'auto', 'https://www.shop.example/') },
  ];

  it('gives the level of the environment the URL belongs to', () => {
    expect(aiAccessFor('https://dev.shop.example/cart?x=1', environments)).toMatchObject({
      level: 'auto',
      match: { project: 'shop', environment: { name: 'dev' } },
    });
    expect(aiAccessFor('https://api.dev.shop.example/v1/orders', environments).level).toBe('auto');
    expect(aiAccessFor('https://abn.shop.example/', environments).level).toBe('ask');
  });

  it('blocks the whole host of a blocked environment, even outside its base path', () => {
    expect(aiAccessFor('https://www.shop.example/banking/depot', environments).level).toBe('blocked');
    expect(aiAccessFor('https://www.shop.example/', environments)).toMatchObject({
      level: 'blocked',
      match: { environment: { name: 'prod' } },
    });
  });

  it('respects the base path of other environments', () => {
    const scoped: ProjectEnvironment[] = [
      { project: 'p', environment: env('dev', 'auto', 'https://host.example/app/') },
    ];
    expect(aiAccessFor('https://host.example/app', scoped).level).toBe('auto');
    expect(aiAccessFor('https://host.example/app/page', scoped).level).toBe('auto');
    expect(aiAccessFor('https://host.example/application', scoped).level).toBe('ask');
  });

  it('asks on unknown sites, other schemes and unparsable URLs', () => {
    expect(aiAccessFor('https://evil.example/', environments)).toEqual({ level: 'ask' });
    expect(aiAccessFor('http://dev.shop.example/', environments).level).toBe('ask'); // other origin
    expect(aiAccessFor('file:///C:/secrets.txt', environments).level).toBe('ask');
    expect(aiAccessFor('not a url', environments).level).toBe('ask');
  });

  it('allows the empty page a browser starts with', () => {
    expect(aiAccessFor('about:blank', environments).level).toBe('auto');
  });
});
