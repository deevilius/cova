import { style, symbols } from '../../../ui/theme.js';
import { wrapText } from './model.js';

/** `**bold**`, `*italic*` and `code` within a line. */
export function inline(line: string): string {
  return line
    .replace(/`([^`\n]+)`/g, (_, code: string) => style.cyan(code))
    .replace(/\*\*([^*\n]+)\*\*/g, (_, bold: string) => style.bold(bold))
    .replace(
      /(^|[\s(])\*([^*\s][^*\n]*?)\*(?=[\s).,:;!?]|$)/g,
      (_, before: string, text: string) => before + style.italic(text),
    );
}

/**
 * The agent's Markdown as terminal lines of at most `width` columns: headings, lists, quotes, code blocks (with a
 * bar on the left) and inline bold, italic and code. Tables and everything else stay as they are.
 */
export function renderMarkdown(text: string, width: number): string[] {
  const lines: string[] = [];
  let fence = false;
  for (const source of text.split('\n')) {
    const line = source.trimEnd();
    if (/^\s*```/.test(line)) {
      fence = !fence;
      const language = line.replace(/^\s*```/, '').trim();
      if (fence && language) {
        lines.push(style.dim(`▏ ${language}`));
      }
      continue;
    }
    if (fence) {
      // code is not wrapped at spaces – it is cut into pieces of the width
      const body =
        line.length === 0 ? [''] : (line.match(new RegExp(`.{1,${Math.max(10, width - 2)}}`, 'g')) ?? ['']);
      lines.push(...body.map((piece) => `${style.dim('▏')} ${style.cyan(piece)}`));
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      const color = level === 1 ? (text: string) => style.bold(style.accent(text)) : style.bold;
      lines.push(...wrapText(heading[2]!, width).map((piece) => color(inline(piece))));
      continue;
    }
    const item = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      const indent = Math.min(6, item[1]!.length);
      const marker = /\d/.test(item[2]!) ? item[2]! : symbols.bullet;
      const lead = ' '.repeat(indent) + marker + ' ';
      wrapText(item[3]!, width - lead.length).forEach((piece, row) =>
        lines.push(
          (row === 0 ? ' '.repeat(indent) + style.accent(marker) + ' ' : ' '.repeat(lead.length)) +
            inline(piece),
        ),
      );
      continue;
    }
    const quote = /^>\s?(.*)$/.exec(line);
    if (quote) {
      lines.push(
        ...wrapText(quote[1]!, width - 2).map(
          (piece) => `${style.dim('│')} ${style.dim(style.italic(inline(piece)))}`,
        ),
      );
      continue;
    }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(line)) {
      lines.push(style.dim('─'.repeat(Math.min(width, 40))));
      continue;
    }
    if (line.startsWith('|')) {
      lines.push(line.length > width ? `${line.slice(0, width - 1)}…` : line);
      continue;
    }
    lines.push(...wrapText(line, width).map(inline));
  }
  return lines;
}

/** A line of a change: added, removed or unchanged context. */
export type DiffLine = { kind: '+' | '-' | ' '; text: string };

/**
 * The lines that change from `before` to `after` (longest common subsequence – fine for the size of one edit), with
 * one line of context around each change. Large texts fall back to "all removed, all added".
 */
export function diffLines(before: string, after: string): DiffLine[] {
  const a = before === '' ? [] : before.split('\n');
  const b = after === '' ? [] : after.split('\n');
  if (a.length * b.length > 250_000) {
    return [
      ...a.map((text) => ({ kind: '-' as const, text })),
      ...b.map((text) => ({ kind: '+' as const, text })),
    ];
  }
  const lcs = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      lcs[i]![j] = a[i] === b[j] ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!);
    }
  }
  const all: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      all.push({ kind: ' ', text: a[i]! });
      i++;
      j++;
    } else if (i < a.length && (j >= b.length || lcs[i + 1]![j]! >= lcs[i]![j + 1]!)) {
      // removed before added, as diffs show it
      all.push({ kind: '-', text: a[i]! });
      i++;
    } else {
      all.push({ kind: '+', text: b[j]! });
      j++;
    }
  }
  // context: unchanged lines next to a change; the rest becomes one "…" line
  const near = (index: number) =>
    [index - 1, index, index + 1].some((other) => all[other] !== undefined && all[other]!.kind !== ' ');
  const shown: DiffLine[] = [];
  all.forEach((line, index) => {
    if (line.kind !== ' ' || near(index)) {
      shown.push(line);
    } else if (shown.at(-1)?.text !== '…' || shown.at(-1)?.kind !== ' ') {
      shown.push({ kind: ' ', text: '…' });
    }
  });
  return shown;
}

/** A diff line in colour: green added, red removed, grey context. */
export function diffText(line: DiffLine): string {
  return line.kind === '+'
    ? style.green(`+ ${line.text}`)
    : line.kind === '-'
      ? style.red(`- ${line.text}`)
      : style.dim(`  ${line.text}`);
}
