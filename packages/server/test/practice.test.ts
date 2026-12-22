import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { scanLibrary } from '@comdirect-qa/cova-engine/commands/library.js';
import { collectRuns } from '@comdirect-qa/cova-engine/model/results.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { StudioServices } from '../src/api.js';
import type { ChatState } from '../src/chat.js';
import { type Practice, practiceRoot, startPractice } from '../src/practice/index.js';
import { matchingTickets } from '../src/practice/services.js';
import { workspaceServices } from '../src/services.js';

const repository = path.resolve(import.meta.dirname, '..', '..', '..');
let root: string;
let practice: Practice;
let studio: StudioServices;

const skip = (source: string) => !['node_modules', 'target'].includes(path.basename(source));

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-practice-'));
  for (const entry of ['requirements', path.join('.github', 'agents'), path.join('projects', 'demo')]) {
    fs.cpSync(path.join(repository, entry), path.join(root, entry), { recursive: true, filter: skip });
  }
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ workspaces: ['projects/*'] }));
  fs.writeFileSync(path.join(root, 'projects', 'demo', '.env.demo'), 'SECRET=1');
  practice = await startPractice(root);
  studio = workspaceServices(practice.workspace, 'test', () => {}, practice.agents, {
    connections: practice.connections,
    practice: true,
  });
});
afterEach(async () => {
  await studio.dispose?.();
  await practice.close();
  fs.rmSync(root, { recursive: true, force: true });
});

/** Answers every permission until the agent waits for the tester. */
async function finishTurn(answer: 'allow' | 'deny' = 'allow'): Promise<ChatState> {
  await vi.waitFor(
    () => {
      const chat = studio.chat()!;
      const open = chat.items.find((item) => item.kind === 'permission' && !item.answer);
      if (open) {
        studio.chatAnswer({ item: open.id, value: answer });
      }
      expect(chat.status).toBe('idle');
    },
    { timeout: 5_000, interval: 5 },
  );
  return studio.chat()!;
}

const said = (chat: ChatState) =>
  chat.items.flatMap((item) => (item.kind === 'agent' ? [item.text] : [])).join('\n');

describe('practice mode', () => {
  it('works on a copy with a clean library and leaves secrets and the real project alone', async () => {
    const copy = path.join(practiceRoot(root), 'projects', 'demo');
    expect(fs.existsSync(path.join(copy, '.env.demo'))).toBe(false);
    const library = scanLibrary(copy, 'demo');
    expect(library.problems.filter(({ level }) => level === 'error')).toEqual([]);
    expect(library.cases).toHaveLength(9);
    expect(scanLibrary(path.join(root, 'projects', 'demo'), 'demo').cases).toHaveLength(6);
    expect((await studio.session()).practice).toBe(true);
    expect(collectRuns(practice.workspace.projects)[0]?.summary).toMatchObject({
      passed: 2,
      failed: 3,
      flaky: 1,
    });
  });

  it('signs in to every simulated service, and refuses a wrong token', async () => {
    for (const service of ['jira', 'confluence', 'jenkins'] as const) {
      expect(await practice.connections.test(service)).toBe('signed in as Pat Practice');
    }
    expect(await practice.connections.test('octane')).toBe('workspace "Practice workspace"');
    for (const service of ['jira', 'octane', 'jenkins', 'confluence'] as const) {
      await practice.connections.save(service, {}, 'wrong-token');
      await expect(practice.connections.test(service)).rejects.toThrow(/401/);
    }
  });

  it('lists the open tickets with their requirement and progress', async () => {
    const { tickets } = await studio.quality!.myTickets({});
    expect(tickets.map(({ key }) => key)).toEqual([
      'SHOP-101',
      'SHOP-102',
      'SHOP-103',
      'SHOP-104',
      'SHOP-105',
      'SHOP-106',
    ]);
    expect(tickets[0]!.requirements[0]!.title).toContain('FA Order overview');
    expect(tickets[1]).toMatchObject({ requirements: [], progress: { cases: 1, drafts: 1 } });
    expect(tickets[2]!.progress).toMatchObject({ cases: 2, inOctane: 2, automated: 2 });
    const page = await fetch(tickets[0]!.requirements[0]!.url);
    expect(await page.text()).toContain('Practice data');
    expect(matchingTickets('project = "OTHER"')).toEqual([]);
  });

  it('publishes a manual case, and an automated test once the case is automated', async () => {
    const quality = studio.quality!;
    const first = await quality.publishCase('demo', { id: 'SAUCE-TC-0008' });
    expect(first.created).toBe(true);
    expect(practice.services.octaneTests().find(({ id }) => id === first.id)).toMatchObject({
      subtype: 'test_manual',
      script: expect.stringContaining('- Open the cart') as string,
    });
    const saved = (await quality.library('demo')).cases.find(({ id }) => id === 'SAUCE-TC-0008')!;
    const spec = 'spec/web/shop/cart/removal.spec.ts';
    fs.writeFileSync(
      path.join(practice.workspace.root, 'projects', 'demo', spec),
      "it('removes a product', { annotation: [testCase('SAUCE-TC-0008')] }, async () => {});\n",
    );
    await quality.saveCase('demo', { ...saved, specs: [`${spec}#removes a product`], kind: 'automated' });
    const changed = (await quality.library('demo')).cases.find(({ id }) => id === 'SAUCE-TC-0008')!;
    expect(changed).toMatchObject({ drift: true, octaneKind: 'manual' });

    const second = await quality.publishCase('demo', { id: 'SAUCE-TC-0008' });
    expect(second).toMatchObject({ created: true, replaced: first.id });
    expect(practice.services.octaneTests().map(({ id }) => id)).toEqual(
      expect.arrayContaining([first.id, second.id]),
    );
    const again = (await quality.library('demo')).cases.find(({ id }) => id === 'SAUCE-TC-0008')!;
    expect(again.drift).toBe(false);
  });

  it('shows the nightly builds and explains a missing connection', async () => {
    const jenkins = await studio.quality!.jenkins();
    expect(jenkins.builds).toHaveLength(12);
    expect(jenkins.summary).toEqual({ passed: 64, failed: 0, skipped: 1 });
    await practice.connections.forget('jira');
    await expect(studio.quality!.ticket('SHOP-101')).rejects.toMatchObject({
      service: 'jira',
      message: expect.stringContaining('Personal access token (JIRA_TOKEN) is missing') as string,
    });
  });

  it('plays the recorded agents behind the guard rails', async () => {
    const { requirements } = (await studio.quality!.ticket('SHOP-101')).ticket;
    studio.startChat({ agent: 'check', input: requirements[0]!.url, ticket: 'SHOP-101' });
    expect(said(await finishTurn())).toContain('I have 3 questions');
    expect(studio.chat()!.ticket).toBe('SHOP-101');
    studio.chatMessage({ text: 'post' });
    await vi.waitFor(() => expect(studio.chat()!.status).toBe('waiting'));
    await finishTurn();
    expect(practice.services.pageComments('4711001').map(({ author }) => author)).toEqual([
      'Pat Practice',
      'Robin Requirement',
    ]);
    studio.chatEnd();

    studio.startChat({
      agent: 'plan',
      project: 'demo',
      libraryCases: true,
      gherkin: true,
      ticket: 'SHOP-101',
    });
    expect(said(await finishTurn())).toContain('SAUCE-TC-0010');
    expect(studio.chatEnd()!.changedFiles).toHaveLength(3);
    const written = scanLibrary(path.join(practice.workspace.root, 'projects', 'demo'), 'demo');
    expect(written.problems.filter(({ level }) => level === 'error')).toEqual([]);
    expect(written.cases.find(({ id }) => id === 'SAUCE-TC-0010')?.gherkin).toContain('Scenario:');
  });

  it('writes nothing the tester denies', async () => {
    studio.startChat({ agent: 'plan', project: 'demo', libraryCases: true, ticket: 'SHOP-106' });
    expect(said(await finishTurn('deny'))).toContain('Nothing written.');
    expect(studio.chatEnd()!.changedFiles).toEqual([]);
    studio.startChat({ agent: 'explore', project: 'demo' });
    expect(said(await finishTurn())).toContain('needs GitHub Copilot');
  });
});
