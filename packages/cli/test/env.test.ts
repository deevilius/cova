import fs from 'node:fs';
import path from 'node:path';

import { defineEnvironment, plaintext, secret } from '@comdirect-qa/cova-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { main } from '../src/cli.js';
import { complete, type CompletionContext } from '@comdirect-qa/cova-engine/commands/completion.js';
import { summarizeEnvironments } from '@comdirect-qa/cova-engine/commands/env.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';

const staging = defineEnvironment({
  ai: 'auto',
  name: 'staging',
  description: 'Shared staging',
  baseUrl: 'https://web.staging.example.com/',
  credentials: {
    customer: { username: 'demo-user', password: secret('STAGING_CUSTOMER_PASSWORD') },
    admin: {
      username: secret('STAGING_ADMIN_USER'),
      password: plaintext('demo-pass', { reason: 'public demo' }),
    },
  },
  headers: { 'x-api-key': secret('STAGING_API_KEY') },
  vars: { token: 'vars-value' },
  excludeTags: ['@destructive'],
});

const prod = defineEnvironment({
  ai: 'blocked',
  name: 'prod',
  baseUrl: 'https://web.example.com/',
  apiUrl: 'https://api.example.com/',
  production: true,
  onlyTags: ['@prod-safe'],
});

const placeholder = defineEnvironment({
  ai: 'auto',
  name: 'int',
  baseUrl: 'https://web.int.placeholder.invalid/',
});

describe('cova env', () => {
  it('summarizes all environments, the first one as default', () => {
    expect(summarizeEnvironments('shop', [staging, prod])).toEqual([
      {
        project: 'shop',
        name: 'staging',
        description: 'Shared staging',
        default: true,
        baseUrl: 'https://web.staging.example.com/',
        apiUrl: 'https://web.staging.example.com/',
        roles: ['customer', 'admin'],
        onlyTags: [],
        excludeTags: ['@destructive'],
        production: false,
        ai: 'auto',
        placeholder: false,
      },
      {
        project: 'shop',
        name: 'prod',
        default: false,
        baseUrl: 'https://web.example.com/',
        apiUrl: 'https://api.example.com/',
        roles: [],
        onlyTags: ['@prod-safe'],
        excludeTags: [],
        production: true,
        ai: 'blocked',
        placeholder: false,
      },
    ]);
  });

  it('never contains credentials, headers, vars or secret names', () => {
    const json = JSON.stringify(summarizeEnvironments('shop', [staging]));
    for (const hidden of ['demo-user', 'demo-pass', 'STAGING_', 'x-api-key', 'vars-value', '$secret']) {
      expect(json).not.toContain(hidden);
    }
  });

  it('selects environments like TEST_ENV and rejects unknown ones', () => {
    expect(summarizeEnvironments('shop', [staging, prod], 'prod').map((env) => env.name)).toEqual(['prod']);
    expect(summarizeEnvironments('shop', [staging, prod], 'all')).toHaveLength(2);
    expect(() => summarizeEnvironments('shop', [staging, prod], 'qa')).toThrowError(CliError);
    expect(() => summarizeEnvironments('shop', [staging], 'qa')).toThrow(
      /shop: Unknown stage "qa"\. Stages: staging, all/,
    );
  });

  it('flags placeholder addresses', () => {
    expect(summarizeEnvironments('shop', [placeholder])[0]!.placeholder).toBe(true);
  });

  it('is completed with its options', async () => {
    const context: CompletionContext = {
      projects: () => ['shop'],
      environments: async () => ['staging', 'prod'],
      tags: () => [],
      specs: () => [],
    };
    expect(await complete(['list', '--st'], context)).toEqual(['--stages', '--stage']);
    expect(await complete(['list', '--stage', 'p'], context)).toEqual(['prod']);
    expect(await complete(['list', '-s', 'st'], context)).toEqual(['staging']);
  });
});

describe('cova env (end to end, no TTY)', () => {
  let dir: string;
  let output: string[];

  beforeEach(() => {
    // inside the workspace, so that environments/index.ts can import @comdirect-qa/cova-core
    dir = fs.mkdtempSync(path.join(import.meta.dirname, '.tmp-env-'));
    fs.writeFileSync(path.join(dir, 'playwright.config.ts'), 'export default {};\n');
    fs.mkdirSync(path.join(dir, 'environments'));
    fs.writeFileSync(
      path.join(dir, 'environments', 'index.ts'),
      `import { defineEnvironment, secret } from '@comdirect-qa/cova-core';
export const environments = [
  defineEnvironment({
    ai: 'auto',
    name: 'local',
    baseUrl: 'https://shop.example.com/',
    credentials: { customer: { username: 'u', password: secret('LOCAL_CUSTOMER_PASSWORD') } },
  }),
  defineEnvironment({ ai: 'auto', name: 'test', baseUrl: 'https://test.shop.example.com/' }),
];
`,
    );
    output = [];
    vi.spyOn(console, 'log').mockImplementation((line: string) => void output.push(line));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('prints JSON and exits with 0', async () => {
    expect(await main(['list', '--stages', '--dir', dir, '--json', '--no-interactive'])).toBe(0);
    const summaries = JSON.parse(output.join('\n')) as Array<{
      name: string;
      baseUrl: string;
      roles: string[];
    }>;
    expect(summaries.map(({ name, baseUrl, roles }) => ({ name, baseUrl, roles }))).toEqual([
      { name: 'local', baseUrl: 'https://shop.example.com/', roles: ['customer'] },
      { name: 'test', baseUrl: 'https://test.shop.example.com/', roles: [] },
    ]);
  });

  it('fails with a CliError for an unknown environment', async () => {
    await expect(main(['list', '--stages', '--dir', dir, '--stage', 'nope', '--json'])).rejects.toThrowError(
      CliError,
    );
    await expect(main(['list', '--dir', dir, '-s', 'tset', '--json'])).rejects.toThrow(/Did you mean "test"/);
  });
});
