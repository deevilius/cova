import { defineEnvironment, type EnvironmentDefinition, plaintext, secret } from '@comdirect-qa/cova-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { doctor } from '../src/commands/doctor.js';
import { stripAnsi } from '../src/ui/theme.js';

const mocks = vi.hoisted(() => ({
  loadEnvironments: vi.fn<() => Promise<EnvironmentDefinition[]>>(),
  loadDotenvFiles: vi.fn(),
  printChecks: vi.fn(() => ({ problems: 0, warnings: 1 })),
}));

vi.mock('../src/project.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/project.js')>()),
  loadEnvironments: mocks.loadEnvironments,
  loadDotenvFiles: mocks.loadDotenvFiles,
}));
vi.mock('../src/commands/setup.js', () => ({
  gatherWorkstationFacts: vi.fn(() => ({})),
  workstationChecks: vi.fn(() => []),
  printChecks: mocks.printChecks,
}));

const base = { headers: {}, timeouts: {}, excludeTags: [], onlyTags: [], features: {}, vars: {} };

const clean = defineEnvironment({
  ai: 'auto',
  ...base,
  name: 'local',
  baseUrl: 'https://www.saucedemo.com/',
});
const messy = defineEnvironment({
  ai: 'auto',
  ...base,
  name: 'int',
  description: 'integration',
  baseUrl: 'https://web.int.placeholder.invalid/',
  excludeTags: ['@destructive'],
  databases: {
    core: {
      connectString: 'db.example.com:1521/CORE',
      user: 'qa',
      password: plaintext('demo', { reason: 'public demo database' }),
    },
  },
  vars: {
    token: secret('INT_TOKEN'),
    present: secret('INT_PRESENT'),
    extra: secret('INT_EXTRA', { optional: true }),
  },
});

let output: string[];
const text = () => output.join('\n');

beforeEach(() => {
  output = [];
  const capture = (line: string = '') => void output.push(stripAnsi(line));
  vi.spyOn(console, 'log').mockImplementation(capture);
  vi.spyOn(console, 'error').mockImplementation(capture);
  vi.stubEnv('INT_TOKEN', '');
  vi.stubEnv('INT_EXTRA', '');
  vi.stubEnv('INT_PRESENT', 'set');
  mocks.loadEnvironments.mockResolvedValue([clean, messy]);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe('cova doctor', () => {
  it('passes a stage with a real address and no secrets', async () => {
    const result = await doctor('/repo/projects/shop', 'local');
    expect(result).toEqual({ problems: 0, warnings: expect.any(Number) });
    expect(text()).toContain('▸ local');
    expect(text()).toContain('web      https://www.saucedemo.com/');
    expect(text()).toContain('no secrets required');
    expect(mocks.loadDotenvFiles).toHaveBeenCalledWith('/repo/projects/shop', ['local']);
  });

  it('reports placeholders, missing secrets and plain-text values with help topics', async () => {
    const result = await doctor('/repo/projects/shop', 'int');
    expect(result.problems).toBe(2);
    expect(result.warnings).toBeGreaterThanOrEqual(2);
    const out = text();
    expect(out).toContain('▸ int · integration');
    expect(out).toContain('db       core');
    expect(out).toContain('excludes @destructive');
    expect(out).toContain('baseUrl (https://web.int.placeholder.invalid/) is a placeholder');
    expect(out).toMatch(/✘ INT_TOKEN not set/);
    expect(out).toMatch(/✔ INT_PRESENT/);
    expect(out).toMatch(/▲ INT_EXTRA not set, optional/);
    expect(out).toMatch(/databases\.core\.password is stored in plain text/);
    expect(out).toContain('cova docs environments');
    expect(out).toContain('cova docs secrets');
  });

  it('checks every stage without a selector', async () => {
    await doctor('/repo/projects/shop');
    expect(mocks.loadDotenvFiles).toHaveBeenCalledWith('/repo/projects/shop', ['local', 'int']);
    expect(text()).toContain('▸ local');
    expect(text()).toContain('▸ int');
  });

  it('reports environments that do not load as one problem', async () => {
    mocks.loadEnvironments.mockRejectedValue(new Error('environments/index.ts: baseUrl is required'));
    const result = await doctor('/repo/projects/shop');
    expect(result.problems).toBe(1);
    expect(text()).toContain('environments/index.ts: baseUrl is required');
    expect(text()).toContain('cova docs environments');
  });

  it('checks the workstation instead of the runtime with --setup', async () => {
    const result = await doctor('/repo/projects/shop', 'local', { setup: true });
    expect(mocks.printChecks).toHaveBeenCalledWith('Workstation', []);
    expect(result.warnings).toBeGreaterThanOrEqual(1);
    expect(text()).not.toContain('Runtime');
  });
});
