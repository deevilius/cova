import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { main, HELP } from '../src/cli.js';
import { commandSpec } from '@comdirect-qa/cova-engine/commandSpec.js';
import { commandHelp } from '../src/help.js';
import {
  agentByName,
  agentInvocation,
  agentPrompt,
  findCopilot,
  listPlans,
  portablePrompt,
  runAgent,
  repositoryPath,
} from '@comdirect-qa/cova-engine/commands/agent.js';
import { complete, type CompletionContext } from '@comdirect-qa/cova-engine/commands/completion.js';
import { copilotSdkState } from '@comdirect-qa/cova-engine/ai/copilotSdk.js';
import { workstationChecks } from '@comdirect-qa/cova-engine/commands/setup.js';
import { CliError } from '@comdirect-qa/cova-engine/output.js';
import type { ProjectInfo } from '@comdirect-qa/cova-engine/workspace.js';

let dir: string;
let project: ProjectInfo;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-agent-'));
  const root = path.join(dir, 'projects', 'shop');
  fs.mkdirSync(path.join(root, 'spec', 'web'), { recursive: true });
  fs.mkdirSync(path.join(root, 'qa', 'features', 'cart'), { recursive: true });
  fs.mkdirSync(path.join(root, 'qa', 'features', 'notes'), { recursive: true });
  fs.writeFileSync(path.join(root, 'spec', 'web', 'cart.spec.ts'), '');
  fs.writeFileSync(path.join(root, 'qa', 'features', 'cart', 'plan.md'), '');
  project = { name: 'shop', root };
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

describe('agentByName', () => {
  it('maps shortcuts, agent names and agent ids', () => {
    expect(agentByName('plan')).toBe('planner');
    expect(agentByName('write')).toBe('generator');
    expect(agentByName('heal')).toBe('healer');
    expect(agentByName('review')).toBe('reviewer');
    expect(agentByName('cova-healer')).toBe('healer');
    expect(agentByName('Reviewer')).toBe('reviewer');
    expect(agentByName('check')).toBe('analyst');
    expect(agentByName('cova-analyst')).toBe('analyst');
    expect(agentByName('explore')).toBe('explorer');
    expect(agentByName('cova-explorer')).toBe('explorer');
    expect(agentByName('hacker')).toBeUndefined();
    expect(agentByName(undefined)).toBeUndefined();
  });
});

describe('agentPrompt', () => {
  it('turns project files into paths from the repository root, with the line', () => {
    expect(repositoryPath('spec/web/cart.spec.ts:12', { workspaceRoot: dir, project, cwd: dir })).toBe(
      'projects/shop/spec/web/cart.spec.ts:12',
    );
    expect(repositoryPath('a login test', { workspaceRoot: dir, project, cwd: dir })).toBe('a login test');
  });

  it('builds the starting prompt of each agent', () => {
    expect(agentPrompt('healer', { project, input: 'spec/web/cart.spec.ts:7' }, dir, dir)).toBe(
      'Fix the failing test projects/shop/spec/web/cart.spec.ts:7 in project shop.',
    );
    expect(agentPrompt('healer', { project }, dir, dir)).toMatch(/failed in the last run/);
    expect(agentPrompt('generator', { project, input: 'qa/features/cart/plan.md' }, dir, dir)).toBe(
      'Write the tests for project shop from projects/shop/qa/features/cart/plan.md.',
    );
    expect(agentPrompt('planner', { project, input: '  ' }, dir, dir)).toMatch(/Ask me for the user story/);
    expect(agentPrompt('planner', { project, input: 'As a customer …' }, dir, dir)).toContain(
      'As a customer …',
    );
    expect(agentPrompt('explorer', { project }, dir, dir)).toBe(
      'Explore the application of project shop. Ask me for the area, page or charter first.',
    );
    expect(agentPrompt('explorer', { project, input: 'cart: boundaries' }, dir, dir)).toBe(
      'Explore the application of project shop. Focus / charter:\n\ncart: boundaries',
    );
    expect(agentPrompt('reviewer', {}, dir, dir)).toBe('Review the test changes against main.');
    expect(agentPrompt('reviewer', { input: 'develop' }, dir, dir)).toBe(
      'Review the test changes against develop.',
    );
  });

  it('starts Copilot CLI with the custom agent and the prompt as one argument each', () => {
    expect(agentInvocation('planner', 'Plan "this"; & that')).toEqual([
      '--agent=cova-planner',
      '--interactive=Plan "this"; & that',
    ]);
  });

  it('names the agent file first in the prompt for other chats', () => {
    const prompt = portablePrompt('healer', { project, input: 'spec/web/cart.spec.ts' }, dir, dir);
    expect(prompt).toMatch(
      /^Act as the COVA agent cova-healer: read \.github\/agents\/cova-healer\.agent\.md/,
    );
    expect(prompt).toContain('.github/copilot-instructions.md');
    expect(prompt).toMatch(
      /\n\nFix the failing test projects\/shop\/spec\/web\/cart\.spec\.ts in project shop\.$/,
    );
  });

  it('only prints the prompt with --print, without Copilot CLI', async () => {
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ workspaces: ['projects/*'] }));
    fs.mkdirSync(path.join(dir, '.github', 'agents'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.github', 'agents', 'cova-reviewer.agent.md'), '');
    const log = vi.mocked(console.log);
    vi.stubEnv('PATH', '');
    vi.stubEnv('COVA_COPILOT', '');
    try {
      expect(await runAgent('reviewer', { project }, { print: true })).toBe(0);
      expect(log.mock.calls.flat().join('\n')).toContain(
        'Review the test changes against main, in project shop.',
      );
      await expect(runAgent('reviewer', { project })).rejects.toThrow(/--print/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('lists the test plans of a project', () => {
    expect(listPlans(project.root)).toEqual(['qa/features/cart/plan.md']);
  });
});

describe('findCopilot', () => {
  it('finds copilot.exe on Windows', () => {
    fs.writeFileSync(path.join(dir, 'copilot.exe'), '');
    expect(findCopilot({ PATH: `${path.join(dir, 'none')};${dir}` }, 'win32')).toEqual({
      command: path.join(dir, 'copilot.exe'),
      args: [],
    });
  });

  it.skipIf(process.platform === 'win32')('finds copilot on Linux and macOS', () => {
    fs.writeFileSync(path.join(dir, 'copilot'), '');
    expect(findCopilot({ PATH: `/nowhere:${dir}` }, 'linux')?.command).toBe(path.join(dir, 'copilot'));
  });

  it('runs an npm installation behind copilot.cmd through node, without a shell', () => {
    const packageDir = path.join(dir, 'node_modules', '@github', 'copilot');
    fs.mkdirSync(packageDir, { recursive: true });
    fs.writeFileSync(
      path.join(packageDir, 'package.json'),
      JSON.stringify({ bin: { copilot: 'npm-loader.js' } }),
    );
    fs.writeFileSync(path.join(dir, 'copilot.cmd'), '');
    expect(findCopilot({ PATH: dir }, 'win32')).toEqual({
      command: process.execPath,
      args: [path.join(packageDir, 'npm-loader.js')],
    });
  });

  it('returns nothing when Copilot CLI is not installed', () => {
    expect(findCopilot({ PATH: dir }, 'win32')).toBeUndefined();
    expect(findCopilot({ COVA_COPILOT: path.join(dir, 'missing.exe') }, 'win32')).toBeUndefined();
  });
});

describe('cova agent commands', () => {
  it('are in the help', () => {
    expect(HELP).toMatch(/ai .*plan, write, heal, review, check, explore/);
  });

  it('reject unknown agents', async () => {
    await expect(main(['ai', 'hacker', '--no-interactive'])).rejects.toThrow(CliError);
    await expect(main(['ai', 'haal', '--no-interactive'])).rejects.toThrow(/Did you mean "heal"/);
    await expect(main(['heal', '--no-interactive'])).rejects.toThrow(/is now "cova ai heal"/);
  });

  it('offer the hand-over to Copilot CLI, but not together with --print', async () => {
    expect(commandHelp(commandSpec('ai')!)).toMatch(/--handover/);
    await expect(main(['ai', 'plan', '--print', '--handover', '--no-interactive'])).rejects.toThrow(
      /only one of --print, --handover and --maintain/,
    );
  });

  it('start a maintenance session only for chats with an agent, never with --print or --handover', async () => {
    expect(commandHelp(commandSpec('ai')!)).toMatch(/--maintain/);
    await expect(main(['ai', 'plan', '--maintain', '--print', '--no-interactive'])).rejects.toThrow(
      /only one of/,
    );
    await expect(main(['ai', 'check', '123', '--maintain', '--no-interactive'])).rejects.toThrow(
      /--maintain applies to the chats/,
    );
    await expect(main(['ai', 'audit', '--maintain', '--no-interactive'])).rejects.toThrow(
      /--maintain applies/,
    );
  });

  it('complete agent names and specs', async () => {
    const context: CompletionContext = {
      projects: () => [],
      environments: async () => [],
      tags: () => [],
      specs: () => ['spec/web/cart.spec.ts'],
    };
    expect(await complete(['a'], context)).toEqual(['app', 'ai']);
    expect(await complete(['ai', 'h'], context)).toEqual(['heal']);
    expect(await complete(['ai', 'e'], context)).toEqual(['explore']);
    expect(await complete(['ai', 'heal', ''], context)).toEqual(['spec/web/cart.spec.ts']);
  });

  it('show up in doctor --setup as an optional tool', () => {
    const base = { nodeVersion: '24.11.0', env: {}, playwrightBrowsers: ['chromium'] };
    const missing = workstationChecks({ ...base, copilotCli: false }).find((check) =>
      check.message.includes('Copilot'),
    );
    expect(missing?.status).toBe('warn');
    expect(workstationChecks(base).some((check) => check.message.includes('Copilot'))).toBe(false);
  });

  it('show the Copilot SDK in doctor --setup – and what is missing without it', () => {
    const base = { nodeVersion: '24.11.0', env: {}, playwrightBrowsers: ['chromium'] };
    const sdk = (state: 'ready' | 'no-runtime' | 'missing') =>
      workstationChecks({ ...base, copilotSdk: state }).find((check) => check.message.includes('SDK'));
    expect(sdk('ready')?.status).toBe('ok');
    expect(sdk('missing')).toMatchObject({
      status: 'warn',
      message: expect.stringContaining('cova ai and the COVA Studio chat need it'),
    });
    expect(sdk('no-runtime')?.message).toContain('without its runtime');
  });

  it('find the Copilot SDK and its runtime', () => {
    const resolver = (ids: string[]) => (id: string) => {
      if (!ids.some((known) => id === known || id === `${known}/package.json`)) {
        throw new Error('not found');
      }
      return id;
    };
    const platform = `@github/copilot-sdk-${process.platform}-${process.arch}`;
    expect(copilotSdkState({}, resolver([]))).toBe('missing');
    expect(copilotSdkState({}, resolver(['@github/copilot-sdk']))).toBe('no-runtime');
    expect(copilotSdkState({}, resolver(['@github/copilot-sdk', platform]))).toBe('ready');
    expect(copilotSdkState({ COPILOT_CLI_PATH: process.execPath }, resolver(['@github/copilot-sdk']))).toBe(
      'ready',
    );
  });
});
