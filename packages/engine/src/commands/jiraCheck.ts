import fs from 'node:fs';
import path from 'node:path';

import { COVA_COMMENT_TITLE } from '@comdirect-qa/cova-confluence';
import type { JiraClient, JiraComment, JiraIssue } from '@comdirect-qa/cova-integrations';

import { CliError, isInteractive } from '../output.js';
import { Connections } from '../quality/connections.js';
import { answer, loadPrompts } from '../ui/prompts.js';
import { style, symbols } from '../ui/theme.js';
import { findCopilot } from './agent.js';
import {
  CATALOG_FILE,
  type CheckOptions,
  DRAFT_DIR,
  draftAndDecide,
  promptWithMaterial,
  readCatalog,
} from './check.js';
import { repositoryRoot } from './confluence.js';

const JIRA_KEY = /^[A-Z][A-Z0-9_]*-\d+$/;

/**
 * The Jira key of an input – `SHOP-123` or a browse link `…/browse/SHOP-123` – or undefined for anything else
 * (e.g. a Confluence page).
 */
export function jiraKeyOf(input: string): string | undefined {
  const text = input.trim();
  if (JIRA_KEY.test(text)) {
    return text;
  }
  const browse = /\/browse\/([A-Z][A-Z0-9_]*-\d+)(?:[?#/]|$)/.exec(text);
  return browse?.[1];
}

export interface JiraCheckContext {
  issue: JiraIssue & { description: string };
  comments: JiraComment[];
  catalog: string;
  reviewer: string;
  date: string;
}

/** A comment COVA posted earlier: it starts with the review title (as Markdown heading or as Jira `h2.`). */
export const isCovaComment = (comment: JiraComment) =>
  new RegExp(`^\\s*(?:#+|h\\d\\.)\\s*${COVA_COMMENT_TITLE}`).test(comment.body);

/** Everything the review of a ticket needs, fetched once: ticket, comments, catalog, who checks. */
export async function loadJiraCheckContext(
  jira: JiraClient,
  key: string,
  root: string,
  today = new Date(),
): Promise<JiraCheckContext> {
  const catalog = readCatalog(root);
  const [issue, comments, reviewer] = await Promise.all([
    jira.ticket(key),
    jira.comments(key),
    jira.currentUser().catch(() => '?'),
  ]);
  return { issue, comments, catalog, reviewer, date: today.toISOString().slice(0, 10) };
}

/** Catalog, ticket and comments as one document; the ticket and its comments stay in Jira wiki markup. */
export function jiraReviewMaterial({ issue, comments, catalog }: JiraCheckContext): string {
  return [
    '<catalog>',
    catalog.trim(),
    '</catalog>',
    '',
    '<ticket>',
    `# ${issue.key} ${issue.summary}`,
    '',
    `Type: ${issue.type ?? '?'} · Status: ${issue.status} · ${issue.url}`,
    '',
    issue.description.trim() || '_No description._',
    '</ticket>',
    '',
    '<comments>',
    comments.length === 0
      ? '_No comments._'
      : comments
          .map(
            (comment) =>
              `### Comment by ${comment.author}, ${comment.created.slice(0, 10)}${isCovaComment(comment) ? ' (COVA)' : ''}\n\n${comment.body.trim()}`,
          )
          .join('\n\n'),
    '</comments>',
  ].join('\n');
}

/** The task for the analyst on a Jira ticket – a component requirement (KA) without a business requirement. */
export function jiraReviewInstructions({ issue, comments, reviewer, date }: JiraCheckContext): string {
  const earlier = comments.filter(isCovaComment).length;
  return [
    `Review the Jira ticket ${issue.key} "${issue.summary}" – a component requirement without a business requirement ` +
      'page – against every criterion of the catalog that applies to a ticket, following the review-requirements skill.',
    'Answer with the review comment only – Markdown, in English, no text before or after it. Do not ask questions,',
    'do not use tools, do not post anything.',
    earlier > 0
      ? `There are ${earlier} earlier COVA review comment(s) with possible answers: do not repeat what was answered, ` +
        'refer to the earlier question numbers, and only list what is still open or new.'
      : 'This ticket has not been reviewed by COVA before.',
    '',
    'Use exactly this structure:',
    '',
    `## ${COVA_COMMENT_TITLE}`,
    '',
    `Reviewed by ${reviewer} · ${date} · ticket ${issue.key} · catalog ${CATALOG_FILE}`,
    '',
    '| Criterion | Status | Reason |',
    '| --- | --- | --- |',
    '| T1 Acceptance criteria present | ✅ / ⚠️ / ❌ / – | one short sentence |',
    '',
    '### Questions',
    '',
    '1. **T2** – “<exact quote from the ticket>” – <question to the author>',
    '',
    'Rules: one table row per catalog criterion, “–” where it does not apply to a ticket; every question quotes the',
    'ticket text it is about (or says “missing” for missing content); invent nothing; if everything is fine write',
    '“No questions.” under the heading.',
  ].join('\n');
}

export function jiraDraftFile(root: string, key: string): string {
  return path.join(root, DRAFT_DIR, `${key}.md`);
}

/** The prompt for Copilot Chat or any other chat (`cova ai check <ticket> --print`). */
export function portableJiraCheckPrompt(context: JiraCheckContext, root: string): string {
  const draft = path.relative(root, jiraDraftFile(root, context.issue.key)).split(path.sep).join('/');
  return [
    'Act as the COVA agent cova-analyst: read .github/agents/cova-analyst.agent.md and ' +
      '.github/skills/review-requirements/SKILL.md and follow them exactly.',
    '',
    jiraReviewInstructions(context),
    '',
    `Write the comment to ${draft} (only that file). The tester posts it afterwards with:`,
    `npx cova jira comment ${context.issue.key} --file ${draft}`,
    '',
    jiraReviewMaterial(context),
  ].join('\n');
}

/**
 * Markdown of a review comment as Jira wiki markup: headings, bold, tables, numbered and bulleted lists, code and
 * links. Enough for what the analyst writes; anything else stays as it is.
 */
export function markdownToJiraWiki(markdown: string): string {
  const inline = (text: string) =>
    text
      .replace(/`([^`]+)`/g, '{{$1}}')
      .replace(/\*\*([^*]+)\*\*/g, '*$1*')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '[$1|$2]');
  const cells = (line: string) =>
    line
      .trim()
      .replace(/^\||\|$/g, '')
      .split('|')
      .map((cell) => inline(cell.trim()));
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const out: string[] = [];
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!;
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      out.push(`h${heading[1]!.length}. ${inline(heading[2]!)}`);
      continue;
    }
    const isRow = /^\s*\|.*\|\s*$/.test(line);
    const next = lines.at(index + 1) ?? '';
    if (isRow && /^\s*\|[\s:|-]+\|\s*$/.test(next)) {
      out.push(`||${cells(line).join('||')}||`);
      index++; // the separator
      continue;
    }
    if (isRow) {
      out.push(`|${cells(line).join('|')}|`);
      continue;
    }
    const numbered = /^(\s*)\d+\.\s+(.*)$/.exec(line);
    if (numbered) {
      out.push(`${'#'.repeat(1 + Math.floor(numbered[1]!.length / 2))} ${inline(numbered[2]!)}`);
      continue;
    }
    const bullet = /^(\s*)[-*]\s+(.*)$/.exec(line);
    if (bullet) {
      out.push(`${'*'.repeat(1 + Math.floor(bullet[1]!.length / 2))} ${inline(bullet[2]!)}`);
      continue;
    }
    out.push(inline(line));
  }
  return out.join('\n');
}

export interface JiraPostOptions {
  yes?: boolean;
  interactive?: boolean;
  jira?: JiraClient;
}

/** Shows the comment, asks, posts it on the ticket. Shared by `cova jira comment` and `cova ai check <ticket>`. */
export async function confirmAndPostJira(
  jira: JiraClient,
  issue: Pick<JiraIssue, 'key' | 'summary' | 'url'>,
  markdown: string,
  { yes = false, interactive = isInteractive() }: JiraPostOptions = {},
): Promise<number> {
  if (!markdown.trim()) {
    throw new CliError('The comment is empty – nothing posted.');
  }
  if (!yes) {
    if (!interactive) {
      throw new CliError(
        'Not posted: confirm in a terminal, or add --yes once the tester has approved the comment.',
      );
    }
    console.log(
      `\n${style.accent(symbols.section)} ${style.bold(`Comment for ${issue.key} "${issue.summary}"`)} ${style.dim(issue.url)}\n`,
    );
    console.log(markdown.trim());
    console.log('');
    const p = await loadPrompts();
    const ok = await answer(
      await p.confirm({ message: 'Post this as a comment on the ticket?', initialValue: false }),
    );
    if (!ok) {
      console.log(style.dim(`${symbols.info} Not posted.`));
      return 0;
    }
  }
  const posted = await jira.addComment(issue.key, markdownToJiraWiki(markdown));
  console.log(`${style.green(symbols.ok)} Comment posted: ${style.secondary(posted.url)}`);
  return 0;
}

/** The Jira client of the connections (Studio settings, `.env` or the environment). */
export async function jiraClient(root: string): Promise<JiraClient> {
  return new Connections({ root }).jira();
}

/** `cova jira comment <ticket> --file <md>` */
export async function postJiraComment(
  input: string,
  file: string | undefined,
  options: JiraPostOptions & { root?: string } = {},
): Promise<number> {
  const key = jiraKeyOf(input);
  if (!key || !file) {
    throw new CliError('Usage: cova jira comment <ticket key> --file <comment.md> [--yes]');
  }
  const resolved = path.resolve(file);
  if (!fs.existsSync(resolved)) {
    throw new CliError(`${file} not found.`);
  }
  const markdown = fs.readFileSync(resolved, 'utf8');
  const jira = options.jira ?? (await jiraClient(options.root ?? repositoryRoot()));
  const issue = await jira.issue(key);
  return confirmAndPostJira(jira, issue, markdown, options);
}

/**
 * `cova ai check <ticket>` – reviews a Jira ticket without business requirement (e.g. a bug fix or a component
 * requirement on its own) against the catalog in ONE Copilot run, then posts the comment on the ticket after the
 * tester confirmed it.
 */
export async function runJiraCheck(
  key: string,
  options: CheckOptions & { jira?: JiraClient } = {},
): Promise<number> {
  const root = options.root ?? repositoryRoot();
  const interactive = options.interactive ?? isInteractive();
  const jira = options.jira ?? (await jiraClient(root));
  const context = await loadJiraCheckContext(jira, key, root);

  if (options.print) {
    console.log(portableJiraCheckPrompt(context, root));
    return 0;
  }
  const copilot = options.copilot ?? findCopilot();
  if (!copilot) {
    throw new CliError(
      `GitHub Copilot CLI not found. Use "cova ai check ${key} --print" to get a prompt for Copilot Chat.`,
    );
  }
  console.log(
    `${style.accent(symbols.section)} ${style.bold(`Checking ${key} "${context.issue.summary}"`)} ` +
      style.dim(`– ${context.comments.length} comment(s), one Copilot run`),
  );
  return draftAndDecide({
    root,
    copilot,
    options,
    interactive,
    prompt: promptWithMaterial(
      jiraReviewInstructions(context),
      jiraReviewMaterial(context),
      path.join(root, DRAFT_DIR, `${key}.context.md`),
      'The catalog, the ticket and its comments',
      root,
    ),
    audit: { ticket: { key, summary: context.issue.summary } },
    draft: jiraDraftFile(root, key),
    title: `Comment for ${key}`,
    postLabel: 'Post it as a comment on the ticket',
    postCommand: (relative) => `cova jira comment ${key} --file ${relative}`,
    post: (text) => confirmAndPostJira(jira, context.issue, text, { yes: true, interactive }),
  });
}
