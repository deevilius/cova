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

const LOGO = String.raw`
    ______ ____ _    __ ___
   / ____// __ \ |  / //   |
  / /    / / / / | / // /| |
 / /___ / /_/ /| |/ // ___ |
 \____/ \____/ |___//_/  |_|`
  .split('\n')
  .slice(1);

const LOGO_WIDTH = Math.max(...LOGO.map((line) => line.length));

/** Words of COVA, the onboard computer: kept in one place so the tone stays consistent (and light). */
export const voice = {
  title: 'COMDIRECT VALIDATION ENGINE',
  greeting: 'COVA online. What shall we validate?',
  systemsCheck: 'SYSTEMS CHECK',
  nominal: 'All systems nominal.',
  problems: (count: number) => `${count} problem${count === 1 ? '' : 's'} detected.`,
  missionReport: 'MISSION REPORT',
};

/**
 * The COVA logo with a status readout beside it: the title, then `info` lines (e.g. `ENV: int | DB: T00`),
 * then the version. Without `info` the readout shows the tagline.
 */
export function banner(version: string, info: string[] = []): string {
  const status = [
    '',
    style.accent(style.bold(voice.title)),
    ...(info.length > 0 ? info : ['Serenity/JS + Playwright Test']).map((line) => style.dim(line)),
    style.dim(`v${version}`),
  ];
  const rows = Math.max(LOGO.length, status.length);
  const lines = Array.from({ length: rows }, (_, index) => {
    const text = status[index];
    const logo = LOGO[index] ?? '';
    return text
      ? `${style.accent(style.bold(pad(logo, LOGO_WIDTH)))}   ${text}`
      : style.accent(style.bold(logo));
  });
  return ['', ...lines, ''].join('\n');
}

/** A status readout line: `ENV: int | DB: T00`. */
export function readout(pairs: Array<[string, string]>): string {
  return pairs.map(([key, value]) => `${key.toUpperCase()}: ${value}`).join(' | ');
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
