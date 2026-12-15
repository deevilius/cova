import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  type Comment,
  type ConfluenceClient,
  ConfluenceError,
  type Page,
} from '@comdirect-qa/cova-confluence';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  checkInvocation,
  copilotPrompt,
  extractComment,
  type CheckContext,
  runCheck,
} from '../src/commands/check.js';
import { commentsToMarkdown, confirmAndPost } from '../src/commands/confluence.js';
import { CliError, isUserError } from '../src/output.js';

const page: Page = {
  id: '42',
  title: 'Order entry',
  spaceKey: 'QA',
  version: 7,
  url: 'https://wiki/42',
  storage: '<p>Die Order wird zeitnah bestätigt.</p>',
};
const covaComment: Comment = {
  id: '1',
  author: 'Tester',
  created: '2026-12-01T10:00',
  storage: '<h2>COVA Anforderungsprüfung</h2><p>1. Wie schnell?</p>',
  isCova: true,
};
const reply: Comment = {
  id: '2',
  parentId: '1',
  author: 'Autor',
  created: '2026-12-02T10:00',
  storage: '<p>2 Sekunden</p>',
  isCova: false,
};

function fakeClient(comments: Comment[] = []): ConfluenceClient & { posted: string[] } {
  const posted: string[] = [];
  return {
    flavor: 'server',
    posted,
    getPage: vi.fn(async () => page),
    listComments: vi.fn(async () => comments),
    addComment: vi.fn(async (_id: string, storage: string) => {
      posted.push(storage);
      return { id: '99', url: 'https://wiki/42#comment-99' };
    }),
    currentUser: vi.fn(async () => 'Erika'),
  };
}

describe('commentsToMarkdown', () => {
  it('nests replies under their comment and marks COVA comments', () => {
    const markdown = commentsToMarkdown([covaComment, reply]);
    expect(markdown).toContain('### Kommentar von Tester, 2026-12-01 (COVA)');
    expect(markdown).toContain('#### Antwort von Autor, 2026-12-02\n\n2 Sekunden');
    expect(commentsToMarkdown([])).toContain('Keine Kommentare');
  });
});

describe('cova check', () => {
  let root: string;
  const copilot = { command: 'copilot', args: [] };
  const draft = '## COVA Anforderungsprüfung\n\n### Rückfragen\n\nKeine Rückfragen.\n';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'cova-check-'));
    fs.mkdirSync(path.join(root, 'requirements'));
    fs.writeFileSync(path.join(root, 'requirements', 'catalog.md'), '- **E1 Keine vagen Begriffe**\n');
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
    vi.restoreAllMocks();
  });

  it('runs Copilot once without chat, shell or file changes – with page, comments and catalog in the prompt', async () => {
    const client = fakeClient([covaComment, reply]);
    const run = vi.fn(async (_copilot: unknown, _args: string[], _cwd: string) => `Here you go:\n\n${draft}`);

    await runCheck('42', { root, client, copilot, run, interactive: false });

    expect(run).toHaveBeenCalledTimes(1);
    const args = run.mock.calls[0]![1];
    expect(args).toEqual(
      expect.arrayContaining([
        '-p',
        '--agent=cova-analyst',
        '-s',
        '--no-ask-user',
        '--deny-tool=shell',
        '--deny-tool=write',
      ]),
    );
    const prompt = args[args.indexOf('-p') + 1]!;
    expect(prompt).toContain('E1 Keine vagen Begriffe');
    expect(prompt).toContain('Die Order wird zeitnah bestätigt.');
    expect(prompt).toContain('2 Sekunden');
    expect(prompt).toContain('1 earlier COVA review comment');
    expect(prompt).toContain('Geprüft von Erika');
    // the draft without Copilot's chatter, nothing posted without confirmation
    expect(fs.readFileSync(path.join(root, 'target', 'requirements-review', '42.md'), 'utf8')).toBe(draft);
    expect(client.posted).toEqual([]);
  });

  it('posts the draft after the tester chose to', async () => {
    const client = fakeClient();
    await runCheck('42', { root, client, copilot, run: async () => draft, yes: true, interactive: false });
    expect(client.posted).toHaveLength(1);
    expect(client.posted[0]).toContain('<h2>COVA Anforderungsprüfung</h2>');
  });

  it('prints a prompt for Copilot Chat with --print and needs no Copilot CLI', async () => {
    const client = fakeClient();
    const output: string[] = [];
    vi.mocked(console.log).mockImplementation((text: string) => void output.push(text));
    await runCheck('42', { root, client, print: true, copilot: undefined, interactive: false });
    expect(output.join('\n')).toContain('Act as the COVA agent cova-analyst');
    expect(output.join('\n')).toContain(
      'npx cova confluence comment 42 --file target/requirements-review/42.md',
    );
  });

  it('moves long material into a file the agent reads, because of the command line limit', () => {
    const context: CheckContext = {
      page,
      comments: [],
      catalog: 'x'.repeat(100),
      reviewer: 'Erika',
      date: '2026-12-14',
    };
    expect(copilotPrompt(context, root, 100_000).contextFile).toBeUndefined();
    const long = copilotPrompt(context, root, 50);
    expect(long.prompt).toContain('target/requirements-review/42.context.md');
    expect(fs.readFileSync(long.contextFile!, 'utf8')).toContain('x'.repeat(100));
  });

  it('builds the Copilot arguments and cleans up its answer', () => {
    expect(checkInvocation('p').slice(0, 3)).toEqual(['-p', 'p', '--agent=cova-analyst']);
    expect(extractComment('```markdown\n## COVA Anforderungsprüfung\nx\n```')).toBe(
      '## COVA Anforderungsprüfung\nx\n',
    );
  });

  it('never posts without a terminal unless --yes is given', async () => {
    await expect(confirmAndPost(fakeClient(), page, draft, { interactive: false })).rejects.toThrow(/--yes/);
    await expect(confirmAndPost(fakeClient(), page, ' ', { yes: true })).rejects.toThrow(/empty/);
  });
});

describe('errors of the Confluence package', () => {
  it('are shown to the user as they are, like CLI errors', () => {
    expect(isUserError(new ConfluenceError('CONFLUENCE_URL is not set.'))).toBe(true);
    expect(isUserError(new CliError('Usage: …', 2))).toBe(true);
    expect(isUserError(new TypeError('x is undefined'))).toBe(false);
  });
});
