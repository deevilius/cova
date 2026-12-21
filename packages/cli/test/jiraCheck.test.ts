import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { JiraClient, JiraComment } from '@comdirect-qa/cova-integrations';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  isCovaComment,
  jiraKeyOf,
  markdownToJiraWiki,
  postJiraComment,
  runJiraCheck,
} from '../src/commands/jiraCheck.js';

const issue = {
  key: 'SHOP-7',
  id: '7',
  summary: 'Round the order total',
  type: 'Bug',
  status: 'Open',
  statusCategory: 'new',
  components: [],
  labels: [],
  fixVersions: [],
  url: 'https://jira.placeholder.invalid/browse/SHOP-7',
  description: 'The total shows *3 decimals* quickly.',
};

const earlier: JiraComment = {
  id: '1',
  author: 'Erika',
  created: '2026-12-01T10:00:00.000+0100',
  body: 'h2. COVA requirements review\n\n# What is quickly?',
};

function fakeJira(comments: JiraComment[] = []) {
  const posted: Array<{ key: string; body: string }> = [];
  const jira = {
    ticket: vi.fn(async () => issue),
    issue: vi.fn(async () => issue),
    comments: vi.fn(async () => comments),
    currentUser: vi.fn(async () => 'Erika'),
    addComment: vi.fn(async (key: string, body: string) => {
      posted.push({ key, body });
      return { id: '9', url: `${issue.url}?focusedCommentId=9` };
    }),
  };
  return { jira: jira as unknown as JiraClient, posted };
}

describe('jiraKeyOf', () => {
  it('reads a key or a browse link, nothing else', () => {
    expect(jiraKeyOf(' SHOP-7 ')).toBe('SHOP-7');
    expect(jiraKeyOf('https://jira.placeholder.invalid/browse/SHOP-7')).toBe('SHOP-7');
    expect(jiraKeyOf('https://jira.placeholder.invalid/browse/SHOP-7?focusedCommentId=1')).toBe('SHOP-7');
    expect(jiraKeyOf('123456')).toBeUndefined();
    expect(jiraKeyOf('https://wiki.placeholder.invalid/pages/viewpage.action?pageId=1')).toBeUndefined();
    expect(jiraKeyOf('shop-7')).toBeUndefined();
  });
});

describe('markdownToJiraWiki', () => {
  it('turns the review comment into Jira markup', () => {
    const wiki = markdownToJiraWiki(
      [
        '## COVA requirements review',
        '',
        '| Criterion | Status | Reason |',
        '| --- | --- | --- |',
        '| T1 **Acceptance** | ✅ | see `total` |',
        '',
        '### Questions',
        '',
        '1. **T2** – “quickly” – how fast?',
        '   1. nested',
        '- a [link](https://x.placeholder.invalid)',
      ].join('\n'),
    );
    expect(wiki.split('\n')).toEqual([
      'h2. COVA requirements review',
      '',
      '||Criterion||Status||Reason||',
      '|T1 *Acceptance*|✅|see {{total}}|',
      '',
      'h3. Questions',
      '',
      '# *T2* – “quickly” – how fast?',
      '## nested',
      '* a [link|https://x.placeholder.invalid]',
    ]);
  });

  it('knows COVA comments in Markdown and in Jira markup', () => {
    expect(isCovaComment(earlier)).toBe(true);
    expect(isCovaComment({ ...earlier, body: '## COVA requirements review' })).toBe(true);
    expect(isCovaComment({ ...earlier, body: 'Thanks' })).toBe(false);
  });
});

describe('cova ai check <ticket>', () => {
  let root: string;
  const copilot = { command: 'copilot', args: [] };
  const draft = '## COVA requirements review\n\n### Questions\n\n1. **A1** – “quickly” – how fast?\n';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-jira-check-'));
    fs.mkdirSync(path.join(root, 'requirements'));
    fs.writeFileSync(path.join(root, 'requirements', 'catalog.md'), '- **A1 No vague terms**\n');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('reviews the ticket in one Copilot run and keeps the draft', async () => {
    const { jira, posted } = fakeJira([earlier]);
    const run = vi.fn(async (_copilot: unknown, _args: string[], _cwd: string) => draft);
    await runJiraCheck('SHOP-7', { root, jira, copilot, run, interactive: false, audit: false });
    const args = run.mock.calls[0]![1];
    const prompt = args[args.indexOf('-p') + 1]!;
    expect(prompt).toContain('Review the Jira ticket SHOP-7 "Round the order total"');
    expect(prompt).toContain('A1 No vague terms');
    expect(prompt).toContain('The total shows *3 decimals* quickly.');
    expect(prompt).toContain('1 earlier COVA review comment');
    expect(prompt).toContain('### Comment by Erika, 2026-12-01 (COVA)');
    expect(prompt).toContain('Reviewed by Erika');
    expect(fs.readFileSync(path.join(root, 'target', 'requirements-review', 'SHOP-7.md'), 'utf8')).toBe(
      draft,
    );
    expect(posted).toEqual([]);
  });

  it('posts the comment as Jira markup once the tester agreed', async () => {
    const { jira, posted } = fakeJira();
    await runJiraCheck('SHOP-7', {
      root,
      jira,
      copilot,
      run: async () => draft,
      yes: true,
      interactive: false,
      audit: false,
    });
    expect(posted).toEqual([
      { key: 'SHOP-7', body: expect.stringContaining('h2. COVA requirements review') },
    ]);
    expect(posted[0]!.body).toContain('# *A1* – “quickly” – how fast?');
  });

  it('prints a prompt for a chat with --print, naming the command that posts', async () => {
    const { jira } = fakeJira();
    const output: string[] = [];
    vi.mocked(console.log).mockImplementation((text: string) => void output.push(text));
    await runJiraCheck('SHOP-7', { root, jira, print: true, interactive: false });
    expect(output.join('\n')).toContain(
      'npx cova jira comment SHOP-7 --file target/requirements-review/SHOP-7.md',
    );
    expect(output.join('\n')).toContain('This ticket has not been reviewed by COVA before.');
  });

  it('posts a reviewed draft with cova jira comment', async () => {
    const { jira, posted } = fakeJira();
    const file = path.join(root, 'draft.md');
    fs.writeFileSync(file, draft);
    await postJiraComment('SHOP-7', file, { jira, yes: true });
    expect(posted).toHaveLength(1);
    await expect(postJiraComment('SHOP-7', undefined, { jira })).rejects.toThrow(/Usage/);
    await expect(postJiraComment('SHOP-7', path.join(root, 'missing.md'), { jira })).rejects.toThrow(
      /not found/,
    );
    await expect(postJiraComment('SHOP-7', file, { jira, interactive: false })).rejects.toThrow(/Not posted/);
    fs.writeFileSync(file, ' ');
    await expect(postJiraComment('SHOP-7', file, { jira, yes: true })).rejects.toThrow(/empty/);
  });
});
