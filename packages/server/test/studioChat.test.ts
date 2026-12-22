import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { verifyAuditLog } from '@comdirect-qa/cova-engine/ai/audit.js';
import type {
  PermissionOption,
  SessionEvents,
  StopReason,
  ToolCall,
} from '@comdirect-qa/cova-engine/ai/session.js';
import { type ChatBackend, ChatManager, type ChatState, chatTool, libraryCasesPrompt } from '../src/chat.js';
import { workspaceServices } from '../src/services.js';
import type { ProjectInfo } from '@comdirect-qa/cova-engine/workspace.js';

const options: PermissionOption[] = [
  { optionId: 'yes', name: 'Allow', kind: 'allow_once' },
  { optionId: 'always', name: 'Always', kind: 'allow_always' },
  { optionId: 'no', name: 'Deny', kind: 'reject_once' },
];

let root: string;
let project: ProjectInfo;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-chat-'));
  fs.mkdirSync(path.join(root, '.github', 'agents'), { recursive: true });
  for (const id of ['cova-generator', 'cova-planner', 'cova-reviewer']) {
    fs.writeFileSync(path.join(root, '.github', 'agents', `${id}.agent.md`), '# agent');
  }
  project = { name: 'shop', root: path.join(root, 'projects', 'shop') } as ProjectInfo;
  fs.mkdirSync(path.join(project.root, 'qa', 'library', 'shop', 'cart'), { recursive: true });
  fs.writeFileSync(
    path.join(project.root, 'qa', 'library', 'capabilities.yml'),
    'prefix: SHOP\ndomains:\n  shop:\n    capabilities:\n      cart:\n        title: Cart\n      checkout:\n        title: Checkout\n',
  );
  fs.writeFileSync(
    path.join(project.root, 'qa', 'library', 'shop', 'cart', 'SHOP-TC-0007.md'),
    [
      '---',
      'type: test-case',
      'id: SHOP-TC-0007',
      'title: A customer adds a product',
      'capability: cart',
      'kind: manual',
      'priority: high',
      'regression: true',
      'status: draft',
      '---',
      '',
      '# A customer adds a product',
      '',
      '## Steps',
      '',
      '1. Add it',
      '',
      '## Expected results',
      '',
      '- it is in the cart',
      '',
    ].join('\n'),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

/** A fake Copilot: each prompt runs the next script against the events (behind the guard rails). */
function fakeBackend(scripts: Array<(events: SessionEvents) => Promise<StopReason>>) {
  const prompts: string[] = [];
  let events!: SessionEvents;
  const state = { closed: false, cancelled: 0 };
  const backend: ChatBackend = async (open) => {
    events = open.events;
    return {
      session: {
        sessionId: 'session-1',
        prompt: async (text) => {
          prompts.push(text);
          const script = scripts.shift();
          return script ? script(events) : 'end_turn';
        },
        cancel: () => {
          state.cancelled++;
        },
      },
      close: () => {
        state.closed = true;
      },
    };
  };
  return { backend, prompts, state };
}

function manager(backend: ChatBackend) {
  const published: ChatState[] = [];
  const chat = new ChatManager(
    root,
    '9.9.9',
    (_type, data) => published.push(structuredClone(data as ChatState)),
    backend,
    0,
  );
  return { chat, published };
}

const until = (check: () => void) => vi.waitFor(check, { timeout: 2000, interval: 5 });

const edit = (file: string): ToolCall => ({
  toolCallId: `edit-${file}`,
  title: `Edit ${file}`,
  kind: 'edit',
  status: 'pending',
  content: [{ type: 'diff', path: path.join(root, file), oldText: 'old', newText: 'new' }],
});

describe('ChatManager', () => {
  it('streams the agent, asks the page for permissions and questions, and writes the audit log', async () => {
    let decision: Promise<string | undefined> | undefined;
    let answer: Promise<unknown> | undefined;
    const { backend, prompts, state } = fakeBackend([
      async (events) => {
        events.text('I will **write** ');
        events.text('the test.');
        const call = edit('projects/shop/spec/web/cart.spec.ts');
        events.toolCall(call);
        decision = events.permission({ sessionId: 's', toolCall: call, options });
        const chosen = await decision;
        events.toolCallUpdate({
          toolCallId: call.toolCallId,
          status: chosen === 'yes' ? 'completed' : 'failed',
        });
        answer = events.elicit({
          sessionId: 's',
          mode: 'form',
          message: 'Which browser?',
          requestedSchema: { properties: { browser: { type: 'string', enum: ['chromium', 'firefox'] } } },
        });
        await answer;
        return 'end_turn';
      },
      async (events) => {
        events.text('Done.');
        return 'end_turn';
      },
    ]);
    const { chat, published } = manager(backend);

    const started = chat.start({ agent: 'generator', project, input: 'a cart test' });
    expect(started).toMatchObject({
      agent: 'generator',
      title: 'Write tests',
      project: 'shop',
      status: 'starting',
    });
    expect(chat.active).toBe(true);
    expect(() => chat.start({ agent: 'reviewer' })).toThrow(expect.objectContaining({ status: 409 }));

    await until(() => expect(chat.snapshot()!.status).toBe('waiting'));
    const waiting = chat.snapshot()!;
    expect(waiting.sessionId).toBe('session-1');
    expect(prompts[0]).toContain('Write the tests for project shop from a cart test');
    expect(waiting.items.map((item) => item.kind)).toEqual(['user', 'agent', 'tool', 'permission']);
    expect(waiting.items[1]).toMatchObject({ text: 'I will **write** the test.' });
    const permission = waiting.items[3] as Extract<ChatState['items'][number], { kind: 'permission' }>;
    // never "always"
    expect(permission.choices).toEqual([
      { value: 'yes', label: 'Allow once' },
      { value: 'no', label: 'Deny' },
    ]);
    expect(permission.tool.diffs).toEqual([
      { path: 'projects/shop/spec/web/cart.spec.ts', oldText: 'old', newText: 'new' },
    ]);

    expect(() => chat.answer(permission.id, { value: 'always' })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
    expect(() => chat.answer(999, { value: 'yes' })).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => chat.send('too early')).toThrow(expect.objectContaining({ status: 409 }));
    chat.answer(permission.id, { value: 'yes' });
    expect(await decision).toBe('yes');

    await until(() => expect(chat.snapshot()!.items.at(-1)!.kind).toBe('question'));
    const question = chat.snapshot()!.items.at(-1) as Extract<
      ChatState['items'][number],
      { kind: 'question' }
    >;
    expect(question.fields[0]).toMatchObject({
      kind: 'select',
      options: ['chromium', 'firefox'],
      message: 'Which browser?',
    });
    chat.answer(question.id, { content: { browser: 'firefox' } });
    expect(await answer).toEqual({ action: 'accept', content: { browser: 'firefox' } });

    await until(() => expect(chat.snapshot()!.status).toBe('idle'));
    expect(chat.snapshot()!.items.find((item) => item.kind === 'permission')).toMatchObject({
      answer: 'Allow once',
    });
    chat.send('Thanks');
    await until(() => expect(chat.snapshot()!.items.at(-1)).toMatchObject({ kind: 'agent', text: 'Done.' }));
    await until(() => expect(chat.snapshot()!.status).toBe('idle'));

    const ended = chat.end()!;
    expect(ended.status).toBe('ended');
    expect(ended.changedFiles).toEqual(['projects/shop/spec/web/cart.spec.ts']);
    expect(ended.next).toEqual([{ label: 'Run spec/web/cart.spec.ts', run: ['spec/web/cart.spec.ts'] }]);
    expect(state.closed).toBe(true);
    expect(chat.active).toBe(false);
    expect(published.at(-1)!.status).toBe('ended');

    const log = path.join(root, ended.audit!);
    expect(verifyAuditLog(log).ok).toBe(true);
    const events = fs
      .readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { event: string; decidedBy?: string; mode?: string });
    expect(events[0]).toMatchObject({ event: 'session-start', mode: 'studio' });
    expect(events.find((entry) => entry.event === 'permission')).toMatchObject({ decidedBy: 'tester' });
    expect(events.map((entry) => entry.event)).toContain('question');
    expect(events.at(-1)!.event).toBe('session-end');
  });

  it('refuses guard-rail files without asking the page', async () => {
    let decision: string | undefined;
    const { backend } = fakeBackend([
      async (events) => {
        const call = edit('.github/copilot-instructions.md');
        events.toolCall(call);
        decision = await events.permission({ sessionId: 's', toolCall: call, options });
        return 'end_turn';
      },
    ]);
    const { chat } = manager(backend);
    chat.start({ agent: 'generator', project });
    await until(() => expect(chat.snapshot()!.status).toBe('idle'));
    expect(decision).toBe('no');
    expect(chat.snapshot()!.items.some((item) => item.kind === 'permission')).toBe(false);
    expect(chat.snapshot()!.items.find((item) => item.kind === 'warning')).toMatchObject({
      text: expect.stringContaining('Guard rail'),
    });
    chat.dispose();
  });

  it('stops a turn: open permissions are denied, questions cancelled', async () => {
    let decision: Promise<string | undefined> | undefined;
    let question: Promise<unknown> | undefined;
    const { backend, state } = fakeBackend([
      async (events) => {
        const call: ToolCall = {
          toolCallId: 'x',
          title: 'npm test',
          kind: 'execute',
          rawInput: { command: 'npm test' },
        };
        events.toolCall(call);
        decision = events.permission({ sessionId: 's', toolCall: call, options });
        question = events.elicit({ sessionId: 's', mode: 'form', message: 'Sure?' });
        await Promise.all([decision, question]);
        return 'cancelled';
      },
    ]);
    const { chat } = manager(backend);
    chat.start({ agent: 'reviewer' });
    await until(() => expect(chat.snapshot()!.status).toBe('waiting'));
    expect(chat.snapshot()!.items.find((item) => item.kind === 'permission')).toMatchObject({
      tool: { command: 'npm test' },
    });
    chat.cancel();
    expect(state.cancelled).toBe(1);
    expect(await decision).toBe('no');
    expect(await question).toEqual({ action: 'cancel' });
    await until(() => expect(chat.snapshot()!.status).toBe('idle'));
    expect(chat.snapshot()!.items.at(-1)).toMatchObject({ kind: 'warning', text: 'Stopped.' });
    chat.end();
  });

  it('reports a backend that does not start or a session that breaks', async () => {
    const { chat } = manager(async () => {
      throw new Error('Copilot is not signed in');
    });
    chat.start({ agent: 'reviewer' });
    await until(() =>
      expect(chat.snapshot()).toMatchObject({ status: 'failed', error: 'Copilot is not signed in' }),
    );
    expect(chat.active).toBe(false);
    expect(chat.end()!.status).toBe('failed');

    const broken = manager(
      fakeBackend([
        async () => {
          throw new Error('Copilot ended');
        },
      ]).backend,
    );
    broken.chat.start({ agent: 'reviewer' });
    await until(() =>
      expect(broken.chat.snapshot()).toMatchObject({ status: 'failed', error: 'Copilot ended' }),
    );
  });

  it('declines a question and stops at max tokens', async () => {
    let answer: Promise<unknown> | undefined;
    const { backend } = fakeBackend([
      async (events) => {
        answer = events.elicit({
          sessionId: 's',
          mode: 'form',
          message: 'Name?',
          requestedSchema: { properties: { a: {}, b: {} } },
        });
        await answer;
        events.warn('careful');
        return 'max_tokens';
      },
    ]);
    const { chat } = manager(backend);
    chat.start({ agent: 'reviewer' });
    await until(() => expect(chat.snapshot()!.status).toBe('waiting'));
    const item = chat.snapshot()!.items.at(-1)!;
    chat.answer(item.id, { decline: true });
    expect(await answer).toEqual({ action: 'decline' });
    await until(() => expect(chat.snapshot()!.status).toBe('idle'));
    expect(
      chat.snapshot()!.items.map((entry) => (entry.kind === 'warning' ? entry.text : entry.kind)),
    ).toEqual(['user', 'question', 'careful', 'The agent stopped (max_tokens).']);
    chat.end();
  });

  it('needs the agent file and a project for library cases', () => {
    const { chat } = manager(fakeBackend([]).backend);
    expect(() => chat.start({ agent: 'healer', project })).toThrow(expect.objectContaining({ status: 404 }));
    expect(() => chat.start({ agent: 'planner', libraryCases: true })).toThrow(
      expect.objectContaining({ status: 400 }),
    );
  });

  it('starts the planner with the library prompt', async () => {
    const { backend, prompts } = fakeBackend([]);
    const { chat } = manager(backend);
    expect(chat.start({ agent: 'planner', project, input: 'SHOP-42', libraryCases: true }).title).toBe(
      'Generate test cases',
    );
    await until(() => expect(prompts).toHaveLength(1));
    expect(prompts[0]).toContain('from: SHOP-42');
    expect(prompts[0]).not.toContain('Gherkin');
    chat.end();
  });

  it('asks the planner for Gherkin with the library cases when wanted', async () => {
    const { backend, prompts } = fakeBackend([]);
    const { chat } = manager(backend);
    chat.start({ agent: 'planner', project, input: 'SHOP-42', libraryCases: true, gherkin: true });
    await until(() => expect(prompts).toHaveLength(1));
    expect(prompts[0]).toContain('"## Gherkin" section in every case');
    chat.end();
  });

  it('ties the cases to the ticket of the workspace', async () => {
    const { backend, prompts } = fakeBackend([]);
    const { chat } = manager(backend);
    chat.start({
      agent: 'planner',
      project,
      input: 'SHOP-42 Pay by invoice',
      libraryCases: true,
      ticket: 'SHOP-42',
    });
    await until(() => expect(prompts).toHaveLength(1));
    expect(prompts[0]).toContain('"jira: [SHOP-42]"');
    chat.end();
  });
});

describe('libraryCasesPrompt', () => {
  it('names the next free id and the capabilities', () => {
    const prompt = libraryCasesPrompt(project, 'https://confluence/pages/123');
    expect(prompt).toContain('Start at id SHOP-TC-0008');
    expect(prompt).toContain('Capabilities of the project (<domain>/<capability>): shop/cart, shop/checkout');
    expect(prompt).toContain('projects/shop/qa/library/<domain>/<capability>/<id>.md');
    expect(prompt).toContain('npx cova qa check -p shop');
    expect(prompt).not.toContain('## Gherkin');
    expect(prompt).not.toContain('jira: [');
  });

  it('asks for a Gherkin scenario per case when wanted', () => {
    const prompt = libraryCasesPrompt(project, 'SHOP-42', { gherkin: true });
    expect(prompt).toContain('"## Gherkin" section in every case');
    expect(prompt).toContain('Given/When/Then');
  });

  it('names the rules of the project, those for Gherkin only when wanted', () => {
    expect(libraryCasesPrompt(project, 'SHOP-42')).toContain('- Steps are in business language');
    expect(libraryCasesPrompt(project, 'SHOP-42')).not.toContain('- A scenario has at most');
    expect(libraryCasesPrompt(project, 'SHOP-42', { gherkin: true })).toContain(
      '- A scenario has at most 10 steps.',
    );
  });

  it('asks before inventing capabilities', () => {
    const empty = { name: 'blank', root: path.join(root, 'projects', 'blank') } as ProjectInfo;
    const prompt = libraryCasesPrompt(empty, 'a description');
    expect(prompt).toContain('Start at id BLANK-TC-0001');
    expect(prompt).toContain('no capabilities.yml yet');
  });
});

describe('chatTool', () => {
  it('shows commands, files and cut diffs', () => {
    const long = 'x'.repeat(7000);
    const tool = chatTool(
      {
        toolCallId: 'e',
        kind: 'edit',
        status: 'completed',
        content: [{ type: 'diff', path: 'spec/a.spec.ts', oldText: null, newText: long }],
      },
      root,
    );
    expect(tool).toMatchObject({ id: 'e', title: 'edit', files: ['spec/a.spec.ts'] });
    expect(tool.diffs[0]!.oldText).toBeUndefined();
    expect(tool.diffs[0]!.newText).toContain('1000 more characters');
    expect(
      chatTool(
        { toolCallId: 'c', kind: 'execute', title: 'Run   tests', rawInput: { command: 'npm test' } },
        root,
      ),
    ).toMatchObject({ title: 'Run tests', command: 'npm test', status: 'pending', diffs: [] });
  });
});

describe('the chat in workspaceServices', () => {
  it('lists the agents and validates what starts a chat', async () => {
    const { findWorkspace } = await import('@comdirect-qa/cova-engine/workspace.js');
    const workspace = findWorkspace(import.meta.dirname)!;
    const live = workspaceServices(workspace, '1.0.0', () => {}, fakeBackend([]).backend);
    // test analysis first, then automation
    expect(live.agents().map((agent) => [agent.shortcut, agent.group])).toEqual([
      ['check', 'analysis'],
      ['explore', 'analysis'],
      ['plan', 'automation'],
      ['write', 'automation'],
      ['heal', 'automation'],
      ['review', 'automation'],
    ]);
    expect(live.agents().find((agent) => agent.shortcut === 'review')!.project).toBe(false);
    expect(live.chat()).toBeNull();
    expect(() => live.startChat({ agent: 'nobody' })).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => live.startChat({ agent: 'review', input: 'x'.repeat(20_001) })).toThrow(
      expect.objectContaining({ status: 413 }),
    );
    expect(() => live.startChat({ agent: 'write', project: 'no-such-project' })).toThrow(
      expect.objectContaining({ status: 404 }),
    );
    expect(() => live.chatAnswer({})).toThrow(expect.objectContaining({ status: 400 }));
    expect(() => live.chatMessage({ text: 'hi' })).toThrow(expect.objectContaining({ status: 409 }));
    expect(live.chatEnd()).toBeNull();
    live.chatCancel();
    live.dispose?.();
  });
});
