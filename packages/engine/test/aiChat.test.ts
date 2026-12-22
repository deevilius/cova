import path from 'node:path';

import { describe, expect, it } from 'vitest';

import { isAutoApproved, loadAutoApproveRules } from '../src/ai/autoApprove.js';
import type { ToolCall } from '../src/ai/session.js';
import { changedFiles, denyOption, formFields, permissionChoices } from '../src/ai/toolCalls.js';
import { nextSteps } from '../src/commands/agent.js';
import { ChatView, toolLabel } from '../src/ui/agentChat.js';

describe('chat helpers', () => {
  const options = [
    { optionId: 'allow_once', kind: 'allow_once', name: 'Allow once' },
    { optionId: 'allow_always', kind: 'allow_always', name: 'Always allow' },
    { optionId: 'reject_once', kind: 'reject_once', name: 'Deny' },
  ];

  it('never offers "always allow"', () => {
    expect(permissionChoices(options)).toEqual([
      { value: 'allow_once', label: 'Allow once' },
      { value: 'reject_once', label: 'Deny' },
    ]);
    expect(denyOption(options)).toBe('reject_once');
  });

  it('turns a form schema into prompts', () => {
    expect(
      formFields({
        sessionId: 's',
        mode: 'form',
        message: 'Which area?',
        requestedSchema: {
          properties: { area: { type: 'string', title: 'Area', description: 'e.g. cart' } },
        },
      }),
    ).toEqual([
      {
        name: 'area',
        kind: 'text',
        message: 'Which area?',
        hint: 'e.g. cart',
        options: undefined,
        initial: undefined,
        required: false,
      },
    ]);
    const fields = formFields({
      sessionId: 's',
      mode: 'form',
      message: 'Details',
      requestedSchema: {
        properties: {
          stage: { type: 'string', enum: ['int', 'abn'] },
          headed: { type: 'boolean', default: true },
          count: { type: 'integer' },
        },
        required: ['stage'],
      },
    });
    expect(fields.map((field) => [field.name, field.kind, field.required])).toEqual([
      ['stage', 'select', true],
      ['headed', 'confirm', false],
      ['count', 'number', false],
    ]);
  });

  it('lists the files the agent changed, from the repository root', () => {
    const calls: ToolCall[] = [
      {
        toolCallId: '1',
        kind: 'edit',
        status: 'completed',
        locations: [{ path: '/repo/projects/shop/qa/features/x/plan.md' }],
      },
      { toolCallId: '2', kind: 'edit', status: 'failed', locations: [{ path: '/repo/a.ts' }] },
      { toolCallId: '3', kind: 'execute', status: 'completed', locations: [{ path: '/repo/b.ts' }] },
    ];
    expect(changedFiles(calls, '/repo')).toEqual(['projects/shop/qa/features/x/plan.md']);
  });

  it('cuts long tool titles to the terminal width', () => {
    expect(toolLabel({ title: 'npx  playwright-cli\nsnapshot' }, 100)).toBe('npx playwright-cli snapshot');
    expect(toolLabel({ title: 'x'.repeat(200) }, 40)).toHaveLength(30);
  });
});

describe('nextSteps', () => {
  const project = { name: 'shop', root: '/repo/projects/shop' };

  it('offers plan after a report, write after a plan and run after specs', () => {
    expect(nextSteps('explorer', ['projects/shop/qa/sessions/2026-12-14-cart/report.md'], project)).toEqual([
      {
        label: 'Plan regression tests from projects/shop/qa/sessions/2026-12-14-cart/report.md',
        agent: 'planner',
        input: 'projects/shop/qa/sessions/2026-12-14-cart/report.md',
      },
    ]);
    expect(nextSteps('planner', ['projects/shop/qa/features/cart/plan.md'], project)).toMatchObject([
      { agent: 'generator', input: 'projects/shop/qa/features/cart/plan.md' },
    ]);
    expect(
      nextSteps(
        'generator',
        ['projects/shop/spec/web/cart.spec.ts', 'projects/shop/src/screenplay/cart/tasks.ts'],
        project,
      ),
    ).toEqual([{ label: 'Run spec/web/cart.spec.ts', run: ['spec/web/cart.spec.ts'] }]);
  });

  it('offers nothing when nothing fitting changed', () => {
    expect(nextSteps('reviewer', ['projects/shop/spec/web/cart.spec.ts'], project)).toEqual([]);
    expect(nextSteps('planner', ['projects/other/qa/features/x/plan.md'], project)).toEqual([]);
    expect(
      nextSteps('planner', ['projects/shop/qa/README.md', 'projects/shop/qa/features/x/notes.md'], project),
    ).toEqual([]);
    expect(
      nextSteps('explorer', ['projects/shop/qa/sessions/2026-12-14-cart/assets/1-qty.png'], project),
    ).toEqual([]);
  });
});

describe('auto-approve', () => {
  // the repository's own rules, so cova and VS Code stay the same
  const rules = loadAutoApproveRules(path.resolve(__dirname, '../../..'));

  it('reads the exploration commands from .vscode/settings.json', () => {
    expect(rules.length).toBeGreaterThan(0);
  });

  // cova browser checks every command itself (ai level of the environment), so it may run without a click
  it.each([
    'npx cova browser snapshot --depth=8',
    'npx cova browser screenshot --filename=target/playwright-cli/explore/login-mobile.png',
    'npx cova browser close; npx cova browser -s=repro open https://www.saucedemo.com',
    'npx cova browser -s=repro click e15',
    'npx cova browser fill e11 standard_user',
    'npx cova browser attr e15 data-test',
    'npx cova list --stages -p saucedemo --json',
  ])('allows %s', (command) => {
    expect(isAutoApproved(command, rules)).toBe(true);
  });

  it.each([
    // a confirmed interaction on an "ask" stage: a person clicks for it
    'npx cova browser click e15 --confirmed',
    'npx cova browser --confirmed click e15',
    'npx cova browser -s=repro snapshot; npx cova browser fill e11 x --confirmed',
    // playwright-cli directly bypasses the guard rails
    'npx playwright-cli snapshot',
    'npx playwright-cli -s=repro click e15',
    'npx playwright-cli eval "el => el.id" e15',
    'npx cova browser snapshot > out.yml',
    'npx cova browser snapshot && rm -rf target',
    'npx cova browser open $(cat url.txt)',
    'npx cova run -p saucedemo',
    'npm run lint',
  ])('asks for %s', (command) => {
    expect(isAutoApproved(command, rules)).toBe(false);
  });

  it('asks for everything without settings', () => {
    expect(loadAutoApproveRules(path.join(__dirname, 'no-such-repo'))).toEqual([]);
    expect(isAutoApproved('npx playwright-cli snapshot', [])).toBe(false);
  });
});

describe('ChatView', () => {
  /** Just enough of @clack/prompts to watch what the view does. */
  function fakePrompts() {
    const shown: string[] = [];
    const prompts = {
      shown,
      spinner: () => ({ start() {}, message() {}, stop() {}, clear() {}, isCancelled: false }),
      log: { message: (text: string) => shown.push(`log:${text}`), warn: () => {}, info: () => {} },
      select: async ({ message }: { message: string }) => (shown.push(`select:${message}`), 'reject_once'),
      isCancel: () => false,
    };
    return prompts;
  }
  const options = [
    { optionId: 'allow_once', kind: 'allow_once', name: 'Allow once' },
    { optionId: 'reject_once', kind: 'reject_once', name: 'Deny' },
  ];
  const request = (command: string) => ({
    sessionId: 's',
    toolCall: { toolCallId: 't', kind: 'execute', title: command, rawInput: { command } },
    options,
  });

  it('allows exploration commands without asking and asks (with the bell) for the rest', async () => {
    const p = fakePrompts();
    let bells = 0;
    const view = new ChatView(p as never, () => {}, {
      autoApprove: [/^npx playwright-cli snapshot\b/],
      bell: () => (bells += 1),
    });
    await expect(view.permission(request('npx playwright-cli snapshot'))).resolves.toBe('allow_once');
    expect(p.shown).toEqual([]);
    await expect(view.permission(request('npx playwright-cli fill e1 x'))).resolves.toBe('reject_once');
    expect(p.shown).toEqual([expect.stringContaining('npx playwright-cli fill e1 x')]);
    expect(bells).toBe(1);
  });

  it('shows the file of an edit instead of "apply_patch"', () => {
    const p = fakePrompts();
    const view = new ChatView(p as never, () => {}, { root: path.resolve('/repo') });
    view.toolCall({ toolCallId: 'e', kind: 'edit', title: 'apply_patch', status: 'pending' });
    view.toolCallUpdate({
      toolCallId: 'e',
      status: 'completed',
      content: [
        { type: 'diff', path: path.resolve('/repo/projects/shop/qa/sessions/2026-12-14-login/report.md') },
      ],
    });
    expect(p.shown.join()).toContain('Edited projects/shop/qa/sessions/2026-12-14-login/report.md');
    expect(changedFiles(view.calls.values(), path.resolve('/repo'))).toEqual([
      'projects/shop/qa/sessions/2026-12-14-login/report.md',
    ]);
  });
});
