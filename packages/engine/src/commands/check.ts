import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import {
  COVA_COMMENT_TITLE,
  type Comment,
  type ConfluenceClient,
  type Page,
  parsePageRef,
} from '@comdirect-qa/cova-confluence';
import { AuditLog, sha256 } from '../acp/audit.js';
import { CliError, isInteractive } from '../output.js';
import { answer, loadPrompts } from '../ui/prompts.js';
import { style, symbols } from '../ui/theme.js';
import { COPILOT_INSTALL_HINT, type CopilotCommand, findCopilot } from './agent.js';
import {
  commentsToMarkdown,
  confirmAndPost,
  confluenceClient,
  pageToMarkdown,
  repositoryRoot,
} from './confluence.js';

/** The central criteria catalog, relative to the repository root. */
export const CATALOG_FILE = 'requirements/catalog.md';
/** Drafts of review comments (git-ignored, like everything under target/). */
export const DRAFT_DIR = path.join('target', 'requirements-review');
/** Above this prompt length the content goes into a file: Windows limits a command line to 32 767 characters. */
export const INLINE_PROMPT_LIMIT = 24_000;

export interface CheckContext {
  page: Page;
  comments: Comment[];
  catalog: string;
  reviewer: string;
  date: string;
}

export function readCatalog(root: string): string {
  const file = path.join(root, CATALOG_FILE);
  if (!fs.existsSync(file)) {
    throw new CliError(
      `The criteria catalog ${CATALOG_FILE} is missing in ${root}. It comes with the COVA repository.`,
    );
  }
  return fs.readFileSync(file, 'utf8');
}

export function draftFile(root: string, pageId: string): string {
  return path.join(root, DRAFT_DIR, `${pageId}.md`);
}

export function contextFile(root: string, pageId: string): string {
  return path.join(root, DRAFT_DIR, `${pageId}.context.md`);
}

/** Everything the review needs, fetched once: page, comments, catalog, who checks. */
export async function loadCheckContext(
  client: ConfluenceClient,
  input: string,
  root: string,
  today = new Date(),
): Promise<CheckContext> {
  const catalog = readCatalog(root);
  const page = await client.getPage(parsePageRef(input));
  const [comments, reviewer] = await Promise.all([
    client.listComments(page.id),
    client.currentUser().catch(() => '?'),
  ]);
  return { page, comments, catalog, reviewer, date: today.toISOString().slice(0, 10) };
}

/** The review material: catalog, page and comments as one Markdown document. */
export function reviewMaterial({ page, comments, catalog }: CheckContext): string {
  return [
    '<catalog>',
    catalog.trim(),
    '</catalog>',
    '',
    '<page>',
    pageToMarkdown(page).trim(),
    '</page>',
    '',
    '<comments>',
    commentsToMarkdown(comments).trim(),
    '</comments>',
  ].join('\n');
}

/** The task for the analyst – the same for Copilot CLI and for a chat (`--print`). */
export function reviewInstructions(context: CheckContext): string {
  const { page, comments, reviewer, date } = context;
  const earlier = comments.filter((comment) => comment.isCova && !comment.parentId).length;
  return [
    `Review the Confluence requirement page "${page.title}" (page ${page.id}, version ${page.version}) against ` +
      'every criterion of the catalog, following the review-requirements skill.',
    'Answer with the review comment only – Markdown, in English, no text before or after it. Do not ask questions,',
    'do not use tools, do not post anything.',
    earlier > 0
      ? `There are ${earlier} earlier COVA review comment(s) with possible answers: do not repeat what was answered, ` +
        'refer to the earlier question numbers, and only list what is still open or new.'
      : 'This page has not been reviewed by COVA before.',
    '',
    'Use exactly this structure:',
    '',
    `## ${COVA_COMMENT_TITLE}`,
    '',
    `Reviewed by ${reviewer} · ${date} · page version ${page.version} · catalog ${CATALOG_FILE}`,
    '',
    '| Criterion | Status | Reason |',
    '| --- | --- | --- |',
    '| T1 Acceptance criteria present | ✅ / ⚠️ / ❌ / – | one short sentence |',
    '',
    '### Questions',
    '',
    '1. **T2** – “<exact quote from the page>” – <question to the author>',
    '',
    'Rules: one table row per catalog criterion; every question quotes the page text it is about (or says',
    '“missing” for missing content); invent nothing; if everything is fine write “No questions.” under the heading.',
  ].join('\n');
}

export interface CopilotPrompt {
  prompt: string;
  /** Set when the material was too long for the command line and went into this file. */
  contextFile?: string;
}

/** The prompt for one non-interactive Copilot run; long material goes into a file the agent reads. */
export function copilotPrompt(
  context: CheckContext,
  root: string,
  limit = INLINE_PROMPT_LIMIT,
): CopilotPrompt {
  return promptWithMaterial(
    reviewInstructions(context),
    reviewMaterial(context),
    contextFile(root, context.page.id),
    'The catalog, the page and its comments',
    root,
    limit,
  );
}

/** Instructions and material in one prompt – or, above `limit`, the material in `file` that the agent reads. */
export function promptWithMaterial(
  instructions: string,
  material: string,
  file: string,
  what: string,
  root: string,
  limit = INLINE_PROMPT_LIMIT,
): CopilotPrompt {
  const inline = `${instructions}\n\n${material}`;
  if (inline.length <= limit) {
    return { prompt: inline };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, material);
  const relative = path.relative(root, file).split(path.sep).join('/');
  return {
    prompt: `${instructions}\n\n${what} are in ${relative} – read that file (only that file).`,
    contextFile: file,
  };
}

/**
 * Copilot CLI arguments for one run without chat: answer only (`-s`), no questions, no repository instructions
 * (everything needed is in the prompt), no shell and no file changes.
 */
export function checkInvocation(prompt: string): string[] {
  return [
    '-p',
    prompt,
    '--agent=cova-analyst',
    '-s',
    '--no-ask-user',
    '--no-custom-instructions',
    '--deny-tool=shell',
    '--deny-tool=write',
  ];
}

/** The prompt for Copilot Chat or any other chat (`cova ai check --print`). */
export function portableCheckPrompt(context: CheckContext, root: string): string {
  const draft = path.relative(root, draftFile(root, context.page.id)).split(path.sep).join('/');
  return [
    'Act as the COVA agent cova-analyst: read .github/agents/cova-analyst.agent.md and ' +
      '.github/skills/review-requirements/SKILL.md and follow them exactly.',
    '',
    reviewInstructions(context),
    '',
    `Write the comment to ${draft} (only that file). The tester posts it afterwards with:`,
    `npx cova confluence comment ${context.page.id} --file ${draft}`,
    '',
    reviewMaterial(context),
  ].join('\n');
}

export type RunCopilot = (copilot: CopilotCommand, args: string[], cwd: string) => Promise<string>;

/** Runs Copilot CLI and returns what it printed (the comment). */
export const runCopilot: RunCopilot = (copilot, args, cwd) =>
  new Promise((resolve, reject) => {
    const child = spawn(copilot.command, [...copilot.args, ...args], {
      cwd,
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    let output = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => (output += chunk));
    child.on('error', (error) =>
      reject(new CliError(`Could not start GitHub Copilot CLI: ${error.message}. ${COPILOT_INSTALL_HINT}`)),
    );
    child.on('exit', (code) =>
      code === 0
        ? resolve(output)
        : reject(
            new CliError(`GitHub Copilot CLI ended with exit code ${code ?? '?'}. ${COPILOT_INSTALL_HINT}`),
          ),
    );
  });

/** Removes anything Copilot may have put around the comment (a code fence, leading chatter). */
export function extractComment(output: string): string {
  let text = output.trim();
  const fenced = /^```(?:markdown|md)?\s*\n([\s\S]*?)\n```$/.exec(text);
  if (fenced) {
    text = fenced[1]!.trim();
  }
  const start = text.indexOf(`## ${COVA_COMMENT_TITLE}`);
  return `${start > 0 ? text.slice(start) : text}\n`;
}

export interface CheckOptions {
  print?: boolean;
  yes?: boolean;
  interactive?: boolean;
  root?: string;
  client?: ConfluenceClient;
  copilot?: CopilotCommand;
  run?: RunCopilot;
  edit?: (file: string) => Promise<void>;
  /** The audit log; `false` for none (tests). */
  audit?: false;
}

/**
 * `cova ai check <page>` – reviews a Confluence requirement page against the catalog in ONE Copilot run (no chat,
 * to save AI credits), then lets the tester edit and confirm the comment before it is posted.
 */
export async function runCheck(input: string | undefined, options: CheckOptions = {}): Promise<number> {
  if (!input?.trim()) {
    throw new CliError('Usage: cova ai check <confluence page url|id> [--print] [--yes]');
  }
  const root = options.root ?? repositoryRoot();
  const interactive = options.interactive ?? isInteractive();
  const client = options.client ?? confluenceClient(root);
  const context = await loadCheckContext(client, input, root);
  const draft = draftFile(root, context.page.id);

  if (options.print) {
    console.log(portableCheckPrompt(context, root));
    return 0;
  }

  const copilot = options.copilot ?? findCopilot();
  if (!copilot) {
    throw new CliError(
      'GitHub Copilot CLI not found. Use "cova ai check <page> --print" to get a prompt for Copilot Chat. ' +
        COPILOT_INSTALL_HINT,
    );
  }

  console.log(
    `${style.accent(symbols.section)} ${style.bold(`Checking "${context.page.title}"`)} ` +
      style.dim(`– version ${context.page.version}, ${context.comments.length} comment(s), one Copilot run`),
  );
  return draftAndDecide({
    root,
    copilot,
    options,
    interactive,
    prompt: copilotPrompt(context, root),
    audit: { page: { id: context.page.id, title: context.page.title, version: context.page.version } },
    draft,
    title: `Comment for "${context.page.title}"`,
    postLabel: 'Post it as a comment on the page',
    postCommand: (relative) => `cova confluence comment ${context.page.id} --file ${relative}`,
    post: (text) => confirmAndPost(client, context.page, text, { yes: true, interactive }),
  });
}

/** What {@link draftAndDecide} needs: the prompt, where the draft goes and how it is posted. */
export interface ReviewRun {
  root: string;
  copilot: CopilotCommand;
  options: Pick<CheckOptions, 'yes' | 'run' | 'edit' | 'audit'>;
  interactive: boolean;
  prompt: CopilotPrompt;
  /** What the audit log names as the reviewed requirement, e.g. `{ page: {...} }` or `{ ticket: {...} }`. */
  audit: Record<string, unknown>;
  draft: string;
  /** The question of the menu, e.g. `Comment for "Checkout"`. */
  title: string;
  postLabel: string;
  /** The command that posts the draft later, for a draft path relative to the working directory. */
  postCommand: (relative: string) => string;
  /** Posts the (edited) comment; the tester already said yes. */
  post: (text: string) => Promise<number>;
}

/**
 * Runs Copilot once, saves the comment as a draft and lets the tester post, edit or drop it – shared by the
 * Confluence and the Jira review.
 */
export async function draftAndDecide(review: ReviewRun): Promise<number> {
  const { root, options, interactive, draft } = review;
  const { prompt, contextFile: material } = review.prompt;
  const audit =
    options.audit === false
      ? undefined
      : AuditLog.start(root, { agent: 'cova-analyst', mode: 'check', ...review.audit });
  // the material is the whole requirement: its hash makes the run traceable without copying it into the log
  audit?.write('prompt', {
    sha256: sha256(`${prompt}${material ? fs.readFileSync(material, 'utf8') : ''}`),
    length: prompt.length,
    tools: 'none (--deny-tool=shell, --deny-tool=write, --no-ask-user)',
  });
  let output: string;
  try {
    output = await (options.run ?? runCopilot)(review.copilot, checkInvocation(prompt), root);
  } catch (error) {
    audit?.write('session-end', { error: error instanceof Error ? error.message : String(error) });
    throw error;
  } finally {
    if (material) {
      fs.rmSync(material, { force: true });
    }
  }
  const comment = extractComment(output);
  if (!comment.trim()) {
    throw new CliError('Copilot returned no comment. Try again, or use --print and Copilot Chat.');
  }
  fs.mkdirSync(path.dirname(draft), { recursive: true });
  fs.writeFileSync(draft, comment);
  audit?.write('agent-message', { text: comment, draft: path.relative(root, draft) });
  const end = (decision: string, code: number) => {
    audit?.write('session-end', { decision });
    return code;
  };
  const relative = path.relative(process.cwd(), draft);

  if (options.yes) {
    return end('posted (--yes)', await review.post(comment));
  }
  if (!interactive) {
    console.log(comment);
    console.log(
      style.dim(`${symbols.info} Draft: ${relative} – post it after review: ${review.postCommand(relative)}`),
    );
    return end('draft only (not interactive)', 0);
  }

  const p = await loadPrompts();
  while (true) {
    const text = fs.readFileSync(draft, 'utf8');
    console.log(`\n${text.trim()}\n`);
    const choice = await answer(
      await p.select({
        message: `${review.title} – what now?`,
        options: [
          { value: 'post', label: review.postLabel },
          { value: 'edit', label: 'Edit it first', hint: relative },
          { value: 'cancel', label: 'Do not post', hint: 'the draft stays in target/' },
        ],
      }),
    );
    if (choice === 'cancel') {
      console.log(style.dim(`${symbols.info} Not posted. Draft: ${relative}`));
      return end('not posted', 0);
    }
    if (choice === 'edit') {
      await (options.edit ?? openInEditor)(draft);
      continue;
    }
    audit?.write('tester-edit', { sha256: sha256(text), changed: text !== comment });
    return end('posted by the tester', await review.post(text));
  }
}

/** Opens a file and waits until the editor is closed: $VISUAL / $EDITOR, else VS Code, else Notepad / vi. */
export async function openInEditor(file: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const configured = env.VISUAL ?? env.EDITOR;
  const command =
    configured ?? (hasCommand('code', env) ? 'code --wait' : process.platform === 'win32' ? 'notepad' : 'vi');
  await new Promise<void>((resolve, reject) => {
    const child = spawn(`${command} "${file}"`, { shell: true, stdio: 'inherit' });
    child.on('error', (error) =>
      reject(new CliError(`Could not open an editor (${command}): ${error.message}`)),
    );
    child.on('exit', () => resolve());
  });
}

function hasCommand(name: string, env: NodeJS.ProcessEnv): boolean {
  const pathValue = env.PATH ?? env.Path ?? '';
  const extensions = process.platform === 'win32' ? ['.cmd', '.exe', ''] : [''];
  return pathValue
    .split(path.delimiter)
    .filter(Boolean)
    .some((dir) => extensions.some((extension) => fs.existsSync(path.join(dir, `${name}${extension}`))));
}
