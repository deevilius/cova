import pc from 'picocolors';

/** Colours are on for terminals and off for pipes, files and NO_COLOR; FORCE_COLOR forces them on. */
export const colors = pc.createColors(
  pc.isColorSupported && (Boolean(process.stdout.isTTY) || Boolean(process.env.FORCE_COLOR)),
);

export const style = {
  bold: colors.bold,
  dim: colors.dim,
  italic: colors.italic,
  underline: colors.underline,
  accent: colors.yellow, // brand colour
  secondary: colors.cyan,
  green: colors.green,
  red: colors.red,
  yellow: colors.yellow,
  cyan: colors.cyan,
  magenta: colors.magenta,
};

export const symbols = {
  ok: '✔',
  fail: '✘',
  warn: '▲',
  info: '›',
  skip: '○',
  flaky: '◐',
  bullet: '•',
  arrow: '→',
  section: '◆',
};

// eslint-disable-next-line no-control-regex -- matching terminal colour codes is the point
const ANSI = /\x1b\[[0-9;]*m/g;

export function stripAnsi(text: string): string {
  return text.replace(ANSI, '');
}

/** Width in terminal columns: ANSI codes don't count, every code point counts one column. */
export function visibleWidth(text: string): number {
  return [...stripAnsi(text)].length;
}

export function pad(text: string, width: number, align: 'left' | 'right' = 'left'): string {
  const fill = ' '.repeat(Math.max(0, width - visibleWidth(text)));
  return align === 'left' ? text + fill : fill + text;
}

const LOGO = [' ▀█▀ ▀▄▀ █▀█ █▀▀ █   █  ', '  █   █  █▀▄ ██▄ █▄▄ █▄▄'];

/** The Tyrell logo with version and tagline. */
export function banner(version: string): string {
  return [
    '',
    style.accent(style.bold(LOGO[0])),
    `${style.accent(style.bold(LOGO[1]))}  ${style.dim(`v${version}`)}`,
    style.dim('  Serenity/JS + Playwright Test · comdirect QA'),
    '',
  ].join('\n');
}

export interface BoxOptions {
  title?: string;
  color?: (text: string) => string;
  padding?: number;
}

/** A rounded box around lines of text. */
export function box(lines: string[], { title, color = style.dim, padding = 1 }: BoxOptions = {}): string {
  const space = ' '.repeat(padding);
  const titleText = title ? ` ${title} ` : '';
  const inner = Math.max(
    visibleWidth(titleText) + 2,
    ...lines.map((line) => visibleWidth(line) + padding * 2),
  );
  const top = titleText
    ? `${color('╭─')}${style.bold(titleText)}${color(`${'─'.repeat(inner - visibleWidth(titleText) - 1)}╮`)}`
    : color(`╭${'─'.repeat(inner)}╮`);
  const body = lines.map(
    (line) => `${color('│')}${space}${pad(line, inner - padding * 2)}${space}${color('│')}`,
  );
  return [top, ...body, color(`╰${'─'.repeat(inner)}╯`)].join('\n');
}

export interface Column {
  header: string;
  align?: 'left' | 'right';
}

/** A table with a header row and aligned columns. */
export function table(columns: Column[], rows: string[][], { indent = 2 } = {}): string {
  const widths = columns.map((column, index) =>
    Math.max(visibleWidth(column.header), ...rows.map((row) => visibleWidth(row[index] ?? ''))),
  );
  const prefix = ' '.repeat(indent);
  const line = (cells: string[]) =>
    prefix +
    cells
      .map((cell, index) => pad(cell, widths[index] ?? 0, columns[index]?.align))
      .join('  ')
      .trimEnd();
  return [
    line(columns.map((column) => style.dim(column.header))),
    prefix + style.dim(widths.map((width) => '─'.repeat(width)).join('  ')),
    ...rows.map(line),
  ].join('\n');
}

/** Section heading, e.g. "◆ Environments". */
export function heading(text: string): string {
  return `${style.accent(symbols.section)} ${style.bold(text)}`;
}

/** Human-readable duration: 850ms, 12.3s, 2m 05s. */
export function formatDuration(milliseconds: number): string {
  if (milliseconds < 1000) {
    return `${Math.round(milliseconds)}ms`;
  }
  const seconds = milliseconds / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${String(Math.round(seconds % 60)).padStart(2, '0')}s`;
}
