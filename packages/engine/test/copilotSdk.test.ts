import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ElicitationRequest, PermissionRequest, SessionEvents, ToolCall } from '../src/acp/session.js';

type Handler = (...args: unknown[]) => Promise<unknown>;
interface FakeConfig {
  [option: string]: unknown;
  onPermissionRequest: Handler;
  onUserInputRequest: Handler;
  onElicitationRequest: Handler;
  hooks: { onPreToolUse: Handler };
}
interface FakeEvent {
  type: string;
  agentId?: string;
  data: Record<string, unknown>;
}

// a fake Copilot SDK: records the session config and lets the tests play the runtime
const sdk = vi.hoisted(() => {
  const state = {
    config: undefined as FakeConfig | undefined,
    clientOptions: undefined as Record<string, unknown> | undefined,
    listener: undefined as ((event: FakeEvent) => void) | undefined,
    startError: undefined as Error | undefined,
    sendAndWait: undefined as ((options: unknown) => Promise<unknown>) | undefined,
    calls: [] as string[],
  };
  class CopilotClient {
    constructor(options: Record<string, unknown>) {
      state.clientOptions = options;
    }
    async start() {
      state.calls.push('start');
      if (state.startError) {
        throw state.startError;
      }
    }
    async stop() {
      state.calls.push('stop');
      return [];
    }
    async createSession(config: FakeConfig) {
      state.config = config;
      return {
        sessionId: 'sdk-1',
        on(listener: (event: FakeEvent) => void) {
          state.listener = listener;
          return () => undefined;
        },
        sendAndWait: (options: unknown) => (state.sendAndWait ?? (async () => undefined))(options),
        abort: async () => {
          state.calls.push('abort');
        },
        disconnect: async () => {
          state.calls.push('disconnect');
        },
      };
    }
  }
  const RuntimeConnection = { forStdio: (options: unknown) => ({ kind: 'stdio', ...(options as object) }) };
  return { state, module: { CopilotClient, RuntimeConnection } };
});

vi.mock('@github/copilot-sdk', () => sdk.module);

const {
  loadAgent,
  openSdkSession,
  relativeTitle,
  SDK_OPTIONS,
  toolCallOf,
  toolCallOfPermission,
  toolKind,
  userInputForm,
} = await import('../src/ai/copilotSdk.js');
const { backendChoice, openAgentConnection } = await import('../src/ai/backend.js');

let root: string;

function fakeEvents(answers: { permission?: string; elicit?: Record<string, unknown> } = {}) {
  const log = {
    text: '',
    calls: [] as ToolCall[],
    updates: [] as ToolCall[],
    permissions: [] as PermissionRequest[],
    questions: [] as ElicitationRequest[],
    warnings: [] as string[],
  };
  const events: SessionEvents = {
    text: (chunk) => {
      log.text += chunk;
    },
    toolCall: (call) => log.calls.push(call),
    toolCallUpdate: (call) => log.updates.push(call),
    permission: async (request) => {
      log.permissions.push(request);
      return answers.permission;
    },
    elicit: async (request) => {
      log.questions.push(request);
      return answers.elicit ? { action: 'accept', content: answers.elicit } : { action: 'decline' };
    },
    warn: (message) => log.warnings.push(message),
  };
  return { events, log };
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-sdk-'));
  fs.mkdirSync(path.join(root, '.github', 'agents'), { recursive: true });
  fs.mkdirSync(path.join(root, '.github', 'skills'), { recursive: true });
  fs.writeFileSync(
    path.join(root, '.github', 'agents', 'cova-reviewer.agent.md'),
    [
      '---',
      'name: cova-reviewer',
      "description: 'Read-only review.'",
      "tools: ['read', 'search', 'execute']",
      "skills: ['review-tests']",
      '---',
      '',
      '# Reviewer',
      '',
      'Review the tests.',
    ].join('\n'),
  );
  Object.assign(sdk.state, {
    config: undefined,
    clientOptions: undefined,
    listener: undefined,
    startError: undefined,
    sendAndWait: undefined,
    calls: [],
  });
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
  vi.unstubAllEnvs();
});

describe('agents for the SDK', () => {
  it('reads a COVA agent file as a custom agent', () => {
    expect(loadAgent(root, 'cova-reviewer')).toEqual({
      name: 'cova-reviewer',
      description: 'Read-only review.',
      tools: ['read', 'search', 'execute'],
      skills: ['review-tests'],
      prompt: '# Reviewer\n\nReview the tests.',
    });
  });

  it('refuses an agent that is not in .github/agents', () => {
    expect(() => loadAgent(root, 'cova-unknown')).toThrow(/not in \.github\/agents/);
  });
});

describe('tool calls in the shape of the guard rails', () => {
  it('knows shell, edit and read tools', () => {
    expect(toolKind('powershell')).toBe('execute');
    expect(toolKind('bash')).toBe('execute');
    expect(toolKind('str_replace_editor')).toBe('edit');
    expect(toolKind('view')).toBe('read');
    expect(toolKind('web_fetch')).toBe('other');
  });

  it('turns a shell call into an execute call with its command', () => {
    expect(
      toolCallOf({ toolCallId: 't1', toolName: 'powershell', arguments: { command: 'git status' } }),
    ).toMatchObject({
      toolCallId: 't1',
      kind: 'execute',
      title: 'git status',
      rawInput: { command: 'git status' },
    });
  });

  it('turns an edit into an edit call with its file', () => {
    const call = toolCallOf({ toolCallId: 't2', toolName: 'edit', arguments: { path: 'projects/a/.env' } });
    expect(call.kind).toBe('edit');
    expect(call.locations).toEqual([{ path: 'projects/a/.env' }]);
    expect(call.content).toEqual([{ type: 'diff', path: 'projects/a/.env' }]);
  });

  it('maps permission requests: shell, write with its diff, read, URL and others', () => {
    expect(
      toolCallOfPermission({ kind: 'shell', toolCallId: 'a', fullCommandText: 'npm test' }),
    ).toMatchObject({
      kind: 'execute',
      title: 'npm test',
      rawInput: { command: 'npm test' },
    });
    expect(
      toolCallOfPermission({
        kind: 'write',
        toolCallId: 'b',
        intention: 'Edit file',
        fileName: 'spec/a.spec.ts',
        fileEdits: [
          {
            before: { path: 'spec/a.spec.ts', content: 'old' },
            after: { path: 'spec/a.spec.ts', content: 'new' },
          },
        ],
      }),
    ).toMatchObject({
      kind: 'edit',
      title: 'Edit file: spec/a.spec.ts',
      content: [{ type: 'diff', path: 'spec/a.spec.ts', oldText: 'old', newText: 'new' }],
    });
    expect(toolCallOfPermission({ kind: 'read', intention: 'Read', path: 'x.ts' })).toMatchObject({
      kind: 'read',
      locations: [{ path: 'x.ts' }],
    });
    expect(toolCallOfPermission({ kind: 'url', intention: 'Fetch', url: 'https://x.test' }).kind).toBe(
      'fetch',
    );
    expect(toolCallOfPermission({ kind: 'memory', intention: 'Remember' }).title).toBe('memory: Remember');
  });

  it('shows paths relative to the repository and names the subject once', () => {
    const repo = path.join('C:', 'dev', 'cova');
    expect(relativeTitle(`Viewing file ${path.join(repo, 'packages', 'a.ts')}`, repo)).toBe(
      'Viewing file packages/a.ts',
    );
    expect(relativeTitle('Read file: c:/dev/cova/.github/x.md', 'C:\\dev\\cova')).toBe(
      'Read file: .github/x.md',
    );
    expect(relativeTitle('npm run lint', repo)).toBe('npm run lint');
    expect(toolCallOfPermission({ kind: 'read', intention: 'Read file: a.ts', path: 'a.ts' }).title).toBe(
      'Read file: a.ts',
    );
  });

  it('asks a question with choices as a selection', () => {
    expect(
      userInputForm('Which stage?', ['local', 'test'], false).requestedSchema?.properties?.['answer'],
    ).toEqual({
      type: 'string',
      title: 'Which stage?',
      enum: ['local', 'test'],
    });
  });
});

describe('a session on the SDK', () => {
  it('opens the agent with skills, streaming and the repository as working directory', async () => {
    const { events } = fakeEvents();
    const opened = await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1.2.3', events });
    expect(opened.session.sessionId).toBe('sdk-1');
    expect(sdk.state.config).toMatchObject({
      workingDirectory: root,
      streaming: true,
      agent: 'cova-reviewer',
      customAgents: [{ name: 'cova-reviewer', tools: ['read', 'search', 'execute'] }],
      skillDirectories: [path.join(root, '.github', 'skills')],
    });
    expect(sdk.state.config?.autopilot).toBeUndefined();
    expect(sdk.state.clientOptions?.clientInfo).toEqual({
      applicationName: 'cova',
      applicationVersion: '1.2.3',
    });
  });

  it('uses COPILOT_CLI_PATH as runtime when it is set', async () => {
    vi.stubEnv('COPILOT_CLI_PATH', 'C:/copilot/copilot.exe');
    await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events: fakeEvents().events });
    expect(sdk.state.clientOptions?.connection).toEqual({ kind: 'stdio', path: 'C:/copilot/copilot.exe' });
  });

  it('asks the tester for every permission – allow once or deny, never more', async () => {
    const allowed = fakeEvents({ permission: 'allow-once' });
    await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events: allowed.events });
    const handler = sdk.state.config!.onPermissionRequest;
    await expect(
      handler({ kind: 'shell', toolCallId: 'c', fullCommandText: 'npm run lint' }, {}),
    ).resolves.toEqual({
      kind: 'approve-once',
    });
    expect(allowed.log.permissions[0]).toMatchObject({
      sessionId: 'sdk-1',
      toolCall: { title: 'npm run lint' },
      options: SDK_OPTIONS,
    });
    expect(SDK_OPTIONS.map((option) => option.kind)).toEqual(['allow_once', 'reject_once']);

    const denied = fakeEvents({ permission: 'reject' });
    await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events: denied.events });
    await expect(sdk.state.config!.onPermissionRequest({ kind: 'read', path: 'a' }, {})).resolves.toEqual({
      kind: 'reject',
    });
    const cancelled = fakeEvents();
    await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events: cancelled.events });
    await expect(sdk.state.config!.onPermissionRequest({ kind: 'read', path: 'a' }, {})).resolves.toEqual({
      kind: 'reject',
    });
  });

  it('refuses a guard-rail file before the tool runs, through the guarded events', async () => {
    const { events, log } = fakeEvents({ permission: 'reject' });
    await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events });
    const hook = sdk.state.config!.hooks.onPreToolUse;
    const verdict = await hook({ toolCallId: 'e', toolName: 'edit', toolArgs: { path: '.env' } }, {});
    expect(verdict).toMatchObject({ permissionDecision: 'deny' });
    expect(log.permissions).toHaveLength(1);
    expect(log.permissions[0]!.toolCall.locations).toEqual([{ path: '.env' }]);
    // an ordinary step runs on – the runtime asks for it where it needs permission
    await expect(
      hook({ toolCallId: 'f', toolName: 'view', toolArgs: { path: 'README.md' } }, {}),
    ).resolves.toBeUndefined();
    expect(log.permissions).toHaveLength(1);
  });

  it('passes the agent’s questions to the tester', async () => {
    const { events, log } = fakeEvents({ elicit: { answer: 'test' } });
    await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events });
    await expect(
      sdk.state.config!.onUserInputRequest({ question: 'Which stage?', choices: ['local', 'test'] }, {}),
    ).resolves.toEqual({ answer: 'test', wasFreeform: false });
    expect(log.questions[0]!.message).toBe('Which stage?');
    await expect(
      sdk.state.config!.onElicitationRequest({
        sessionId: 'sdk-1',
        message: 'Details',
        requestedSchema: { type: 'object', properties: { answer: { type: 'string' } } },
      }),
    ).resolves.toEqual({ action: 'accept', content: { answer: 'test' } });
  });

  it('streams text and steps of the main agent – not of its sub-agents', async () => {
    const { events, log } = fakeEvents();
    await openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events });
    const emit = sdk.state.listener!;
    emit({ type: 'assistant.message_delta', data: { deltaContent: 'Hello ' } });
    emit({ type: 'assistant.message_delta', agentId: 'sub', data: { deltaContent: 'hidden' } });
    emit({ type: 'assistant.message_delta', data: { deltaContent: 'tester' } });
    emit({
      type: 'tool.execution_start',
      data: { toolCallId: 's1', toolName: 'powershell', arguments: { command: 'npm run lint' } },
    });
    emit({ type: 'tool.execution_start', agentId: 'sub', data: { toolCallId: 's2', toolName: 'view' } });
    emit({ type: 'tool.execution_complete', data: { toolCallId: 's1', success: true } });
    emit({ type: 'tool.execution_complete', data: { toolCallId: 's2', success: true } });
    emit({ type: 'session.error', data: { message: 'rate limited' } });
    expect(log.text).toBe('Hello tester');
    expect(log.calls.map((call) => call.title)).toEqual(['npm run lint']);
    expect(log.updates).toEqual([{ toolCallId: 's1', status: 'completed' }]);
    expect(log.warnings).toEqual(['Copilot: rate limited']);
  });

  it('prompts, cancels and closes', async () => {
    let finish: (() => void) | undefined;
    sdk.state.sendAndWait = () => new Promise<void>((resolve) => (finish = resolve));
    const opened = await openSdkSession({
      agent: 'cova-reviewer',
      cwd: root,
      version: '1',
      events: fakeEvents().events,
    });
    const turn = opened.session.prompt('Review HEAD~1');
    opened.session.cancel();
    finish!();
    await expect(turn).resolves.toBe('cancelled');

    sdk.state.sendAndWait = async () => undefined;
    await expect(opened.session.prompt('Again')).resolves.toBe('end_turn');

    sdk.state.sendAndWait = async () => {
      throw new Error('connection lost');
    };
    await expect(opened.session.prompt('Once more')).rejects.toThrow('Copilot: connection lost');

    opened.close();
    await vi.waitFor(() => expect(sdk.state.calls).toEqual(['start', 'abort', 'disconnect', 'stop']));
  });

  it('reports a runtime that does not start', async () => {
    sdk.state.startError = new Error('SDK protocol version mismatch');
    await expect(
      openSdkSession({ agent: 'cova-reviewer', cwd: root, version: '1', events: fakeEvents().events }),
    ).rejects.toThrow(/did not start: SDK protocol version mismatch/);
    expect(sdk.state.calls).toEqual(['start', 'stop']);
  });
});

describe('choosing the backend', () => {
  it('reads COVA_AI_BACKEND', () => {
    expect(backendChoice({})).toBe('auto');
    expect(backendChoice({ COVA_AI_BACKEND: 'SDK' })).toBe('sdk');
    expect(backendChoice({ COVA_AI_BACKEND: 'acp' })).toBe('acp');
    expect(() => backendChoice({ COVA_AI_BACKEND: 'cloud' })).toThrow(/sdk, acp or auto/);
  });

  it('opens the SDK session by default', async () => {
    const connection = await openAgentConnection(
      { agent: 'cova-reviewer', cwd: root, version: '1', events: fakeEvents().events },
      'auto',
    );
    expect(connection.backend).toBe('sdk');
  });

  it('falls back to Copilot CLI over ACP when the SDK runtime does not start – and says so', async () => {
    sdk.state.startError = new Error('blocked');
    vi.stubEnv('PATH', '');
    vi.stubEnv('Path', '');
    vi.stubEnv('LOCALAPPDATA', root);
    vi.stubEnv('HOME', root);
    vi.stubEnv('USERPROFILE', root);
    const { events, log } = fakeEvents();
    await expect(
      openAgentConnection({ agent: 'cova-reviewer', cwd: root, version: '1', events }, 'auto'),
    ).rejects.toThrow(/Copilot CLI not found/);
    expect(log.warnings[0]).toMatch(/did not start: blocked.*Using GitHub Copilot CLI \(ACP\) instead/);
  });
});
