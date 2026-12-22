import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectInfo, ProjectSelection } from '@comdirect-qa/cova-engine/workspace.js';

/** Prompts that answer from a script: every question takes the next answer (a value or a function of the question). */
const fake = vi.hoisted(() => {
  type Question = { message: string; options?: Array<{ value: unknown; label?: string }> };
  const state = {
    answers: [] as unknown[],
    questions: [] as string[],
    output: [] as string[],
  };
  const ask = async (question: Question) => {
    state.questions.push(question.message);
    if (state.answers.length === 0) {
      throw new Error(`Unexpected question: ${question.message}`);
    }
    const next = state.answers.shift();
    return typeof next === 'function' ? (next as (q: Question) => unknown)(question) : next;
  };
  const say = (line: string) => void state.output.push(line);
  const prompts = {
    select: ask,
    multiselect: ask,
    text: ask,
    confirm: ask,
    note: (message: string, title?: string) => say(`[note ${title ?? ''}] ${message}`),
    intro: say,
    outro: say,
    log: { message: say, info: say, success: say, step: say, warn: say, error: say },
    spinner: () => ({ start: say, message: say, stop: say, error: say }),
  };
  return { state, prompts };
});

const mocks = vi.hoisted(() => ({
  runProjects: vi.fn(),
  confirmProduction: vi.fn(async () => true),
  writeMemory: vi.fn(),
  report: vi.fn(async (_root: string, _options: object) => 0),
  runAgent: vi.fn(async () => 0),
  runAgentSession: vi.fn(),
  copilotSdkState: vi.fn((): 'ready' | 'missing' => 'ready'),
}));

vi.mock('@comdirect-qa/cova-engine/ui/prompts.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@comdirect-qa/cova-engine/ui/prompts.js')>()),
  loadPrompts: async () => fake.prompts,
}));
vi.mock('@comdirect-qa/cova-engine/runProjects.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@comdirect-qa/cova-engine/runProjects.js')>()),
  runProjects: mocks.runProjects,
}));
vi.mock('@comdirect-qa/cova-engine/ui/guard.js', () => ({
  confirmProduction: mocks.confirmProduction,
  productionStages: vi.fn(async () => []),
}));
vi.mock('@comdirect-qa/cova-engine/ui/memory.js', () => ({
  readMemory: vi.fn(() => ({})),
  writeMemory: mocks.writeMemory,
}));
vi.mock('@comdirect-qa/cova-engine/commands/completion.js', () => ({
  listSpecs: vi.fn(() => ['spec/web/cart.spec.ts']),
}));
vi.mock('@comdirect-qa/cova-engine/commands/report.js', () => ({ report: mocks.report }));
vi.mock('@comdirect-qa/cova-engine/commands/agent.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@comdirect-qa/cova-engine/commands/agent.js')>()),
  runAgent: mocks.runAgent,
  runAgentSession: mocks.runAgentSession,
}));
vi.mock('@comdirect-qa/cova-engine/ai/copilotSdk.js', () => ({ copilotSdkState: mocks.copilotSdkState }));

const { actions } = await import('../src/interactive.js');

const shop: ProjectInfo = { name: 'shop', root: '/repo/projects/shop' };
const selection: ProjectSelection = { projects: [shop], candidates: [] };
const run = (exitCode: number) => [{ project: shop, stage: 'int', exitCode }];
const newSpec = 'projects/shop/spec/web/cart.spec.ts';

function script(...answers: unknown[]) {
  fake.state.answers.push(...answers);
}

beforeEach(() => {
  fake.state.answers.length = 0;
  fake.state.questions.length = 0;
  fake.state.output.length = 0;
  vi.clearAllMocks();
  mocks.runProjects.mockResolvedValue(run(0));
  mocks.copilotSdkState.mockReturnValue('ready');
  mocks.runAgentSession.mockResolvedValue({ exitCode: 0, changedFiles: [newSpec] });
});

afterEach(() => {
  // every scripted answer must have been asked for
  expect(fake.state.answers).toEqual([]);
});

describe('agent wizard', () => {
  it('runs the specs the agent wrote and offers the next steps after the run', async () => {
    script('generator', 0, 'menu');
    await expect(actions.agent(selection)).resolves.toBe(0);
    expect(fake.state.questions).toEqual([
      'Which agent?',
      'What next?',
      expect.stringContaining('All green'),
    ]);
    expect(mocks.runAgentSession).toHaveBeenCalledWith('generator', { project: shop, input: '' });
    expect(mocks.runProjects).toHaveBeenCalledWith([shop], { extraArgs: ['spec/web/cart.spec.ts'] });
    expect(mocks.writeMemory).toHaveBeenCalledWith(expect.objectContaining({ projects: ['shop'] }));
  });

  it('re-runs failures, opens reports and asks the healer after a red run', async () => {
    mocks.runProjects.mockResolvedValueOnce(run(1)).mockResolvedValueOnce(run(1));
    mocks.copilotSdkState.mockReturnValueOnce('ready').mockReturnValue('missing');
    script('generator', 0, 'rerun', 'serenity', 'playwright', 'heal', 'menu');
    await expect(actions.agent(selection)).resolves.toBe(1);
    expect(mocks.runProjects.mock.calls[1]![1]).toMatchObject({ lastFailed: true });
    expect(mocks.report.mock.calls.map((call) => call[1])).toEqual([
      expect.objectContaining({ playwright: false }),
      expect.objectContaining({ playwright: true }),
    ]);
    expect(mocks.runAgent).toHaveBeenCalledWith('healer', { project: shop, input: '' }, { print: true });
  });

  it('runs nothing when production is not confirmed', async () => {
    mocks.confirmProduction.mockResolvedValueOnce(false);
    script('generator', 0);
    await expect(actions.agent(selection)).resolves.toBe(0);
    expect(mocks.runProjects).not.toHaveBeenCalled();
  });

  it('prints the prompt for Copilot Chat when the Copilot SDK is missing', async () => {
    mocks.copilotSdkState.mockReturnValue('missing');
    script('healer', '');
    await actions.agent(selection);
    expect(fake.state.output[0]).toContain('GitHub Copilot SDK is not ready');
    expect(mocks.runAgent).toHaveBeenCalledWith('healer', { project: shop, input: '' }, { print: true });
  });
});
