import fs from 'node:fs';
import path from 'node:path';

import { config as loadDotenv } from 'dotenv';

import {
  type Comment,
  type ConfluenceClient,
  confluenceSettings,
  createClient,
  markdownToStorage,
  type Page,
  parsePageRef,
  storageToMarkdown,
} from '@comdirect-qa/cova-confluence';
import { CliError, isInteractive } from '../output.js';
import { answer, loadPrompts } from '../ui/prompts.js';
import { style, symbols } from '../ui/theme.js';
import { findWorkspace } from '../workspace.js';

/** The repository root (npm workspace), else the current directory. */
export function repositoryRoot(cwd = process.cwd()): string {
  return findWorkspace(cwd)?.root ?? cwd;
}

/** Loads `.env` of the repository root for the Confluence settings. Variables already set in the shell win. */
export function loadConfluenceEnv(root = repositoryRoot()): void {
  const file = path.join(root, '.env');
  if (fs.existsSync(file)) {
    loadDotenv({ path: file, quiet: true });
  }
}

/** The configured client – after loading `.env`. */
export function confluenceClient(root = repositoryRoot()): ConfluenceClient {
  loadConfluenceEnv(root);
  return createClient();
}

/** Comments as Markdown: top-level comments with their replies indented below. */
export function commentsToMarkdown(comments: Comment[]): string {
  if (comments.length === 0) {
    return '_Keine Kommentare._\n';
  }
  const byParent = new Map<string | undefined, Comment[]>();
  for (const comment of comments) {
    const parent = comments.some((c) => c.id === comment.parentId) ? comment.parentId : undefined;
    byParent.set(parent, [...(byParent.get(parent) ?? []), comment]);
  }
  const render = (comment: Comment, depth: number): string => {
    const head = `${'#'.repeat(Math.min(3 + depth, 6))} ${depth > 0 ? 'Antwort von' : 'Kommentar von'} ${comment.author}, ${comment.created.slice(0, 10)}${comment.isCova ? ' (COVA)' : ''}`;
    const body = storageToMarkdown(comment.storage).trim();
    const replies = (byParent.get(comment.id) ?? []).map((reply) => render(reply, depth + 1));
    return [head, body, ...replies].join('\n\n');
  };
  return `${(byParent.get(undefined) ?? []).map((comment) => render(comment, 0)).join('\n\n')}\n`;
}

export function pageToMarkdown(page: Page): string {
  return (
    `# ${page.title}\n\n` +
    `Space: ${page.spaceKey ?? '?'} · Seite ${page.id} · Version ${page.version} · ${page.url}\n\n` +
    storageToMarkdown(page.storage)
  );
}

/** `cova confluence page <ref>` */
export async function printPage(input: string, { json = false } = {}): Promise<number> {
  const page = await confluenceClient().getPage(parsePageRef(input));
  if (json) {
    console.log(JSON.stringify({ ...page, markdown: storageToMarkdown(page.storage) }, null, 2));
  } else {
    console.log(pageToMarkdown(page));
  }
  return 0;
}

/** `cova confluence comments <ref>` */
export async function printComments(input: string, { json = false } = {}): Promise<number> {
  const client = confluenceClient();
  const page = await client.getPage(parsePageRef(input));
  const comments = await client.listComments(page.id);
  if (json) {
    console.log(
      JSON.stringify(
        comments.map((comment) => ({ ...comment, markdown: storageToMarkdown(comment.storage) })),
        null,
        2,
      ),
    );
  } else {
    console.log(commentsToMarkdown(comments));
  }
  return 0;
}

export interface PostOptions {
  /** Post without asking (only when the tester confirmed elsewhere). */
  yes?: boolean;
  interactive?: boolean;
  client?: ConfluenceClient;
}

/**
 * `cova confluence comment <ref> --file <md>` – shows the comment and posts it as one page comment after the
 * tester confirmed. Without a terminal only with `--yes`.
 */
export async function postComment(
  input: string,
  file: string | undefined,
  options: PostOptions = {},
): Promise<number> {
  if (!file) {
    throw new CliError('Usage: cova confluence comment <page url|id> --file <comment.md> [--yes]');
  }
  const resolved = path.resolve(file);
  if (!fs.existsSync(resolved)) {
    throw new CliError(`${file} not found.`);
  }
  const markdown = fs.readFileSync(resolved, 'utf8');
  const client = options.client ?? confluenceClient();
  const page = await client.getPage(parsePageRef(input));
  return confirmAndPost(client, page, markdown, options);
}

/** Shows the comment, asks, posts. Shared by `cova confluence comment` and `cova ai check`. */
export async function confirmAndPost(
  client: ConfluenceClient,
  page: Page,
  markdown: string,
  { yes = false, interactive = isInteractive() }: PostOptions = {},
): Promise<number> {
  if (!markdown.trim()) {
    throw new CliError('The comment is empty – nothing posted.');
  }
  const storage = markdownToStorage(markdown);
  if (!yes) {
    if (!interactive) {
      throw new CliError(
        'Not posted: confirm in a terminal, or add --yes once the tester has approved the comment.',
      );
    }
    console.log(
      `\n${style.accent(symbols.section)} ${style.bold(`Comment for "${page.title}"`)} ${style.dim(page.url)}\n`,
    );
    console.log(markdown.trim());
    console.log('');
    const p = await loadPrompts();
    const ok = await answer(
      await p.confirm({ message: 'Post this as a comment on the page?', initialValue: false }),
    );
    if (!ok) {
      console.log(style.dim(`${symbols.info} Not posted.`));
      return 0;
    }
  }
  const posted = await client.addComment(page.id, storage);
  console.log(`${style.green(symbols.ok)} Comment posted: ${style.secondary(posted.url)}`);
  return 0;
}

/** `cova confluence test` – checks the settings and the connection, never prints the token. */
export async function testConnection(root = repositoryRoot()): Promise<number> {
  loadConfluenceEnv(root);
  const settings = confluenceSettings();
  const user = await createClient(settings).currentUser();
  console.log(
    `${style.green(symbols.ok)} Confluence ${settings.flavor === 'cloud' ? 'Cloud' : 'Server / Data Center'} ` +
      `${style.secondary(settings.baseUrl)} – signed in as ${style.bold(user)}`,
  );
  return 0;
}
