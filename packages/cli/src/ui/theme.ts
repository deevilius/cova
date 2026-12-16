import pc from 'picocolors';

/** Colours are on for terminals and off for pipes, files and NO_COLOR; FORCE_COLOR forces them on. */
export const colors = pc.createColors(
  pc.isColorSupported && (Boolean(process.stdout.isTTY) || Boolean(process.env.FORCE_COLOR)),
);

/** Whether cova draws in colour (off for pipes, files and NO_COLOR). */
export const colorful = colors.isColorSupported;

/**
 * COVA_THEME=light: colours that stay readable on a light background (yellow on white is not) – the default suits
 * dark terminals.
 */
export const lightTheme = process.env.COVA_THEME === 'light';

export const style = {
  bold: colors.bold,
  dim: colors.dim,
  italic: colors.italic,
  underline: colors.underline,
  inverse: colors.inverse,
  accent: lightTheme ? colors.magenta : colors.yellow, // brand colour
  secondary: lightTheme ? colors.blue : colors.cyan,
  green: colors.green,
  red: colors.red,
  yellow: lightTheme ? colors.magenta : colors.yellow,
  cyan: lightTheme ? colors.blue : colors.cyan,
  magenta: colors.magenta,
  /** Text on a coloured block, e.g. the status bar. */
  onAccent: (text: string) =>
    colors.bold(lightTheme ? colors.bgMagenta(colors.white(text)) : colors.bgYellow(colors.black(text))),
  onSecondary: (text: string) =>
    lightTheme ? colors.bgBlue(colors.white(text)) : colors.bgCyan(colors.black(text)),
  onGray: (text: string) => colors.bgBlackBright(colors.white(text)),
  onRed: (text: string) => colors.bold(colors.bgRed(colors.white(text))),
  onGreen: (text: string) => colors.bgGreen(colors.black(text)),
};

/** A colour name for Ink's props (borders) in the theme: blue for cyan and magenta for yellow on light terminals,
 * `undefined` without colours. */
export const themedColor = (name: string): string | undefined =>
  colorful ? (lightTheme ? ({ cyan: 'blue', yellow: 'magenta' }[name] ?? name) : name) : undefined;

/** Colours of Ink's own props (borders, backgrounds), by role – `undefined` without colours. */
export const inkColor = (
  role: 'focus' | 'frame' | 'danger' | 'ok' | 'accent' | 'backdrop',
): string | undefined =>
  colorful
    ? {
        focus: lightTheme ? 'blue' : 'cyan',
        frame: 'gray',
        danger: 'red',
        ok: 'green',
        accent: lightTheme ? 'magenta' : 'yellow',
        // behind dialogs: covers the screen under them
        backdrop: lightTheme ? 'white' : 'black',
      }[role]
    : undefined;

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

/** Icons of the menu sections: Unicode, or a Nerd Font's (COVA_ICONS=nerd) when the terminal has one. */
export const sectionIcons: Record<string, string> =
  process.env.COVA_ICONS === 'nerd'
    ? {
        Test: '\uf0c3',
        AI: '\uf544',
        'AI · Automation': '\uf544',
        'AI · Manual': '\uf544',
        Tools: '\uf0ad',
        Help: '\uf059',
      }
    : { Test: '▶', AI: '✦', 'AI · Automation': '✦', 'AI · Manual': '✦', Tools: '⚒', Help: '?' };

/** A bar of `width` cells, `parts` filled in their colours one after the other (the rest is empty). */
export function bar(total: number, width: number, parts: Array<[number, (text: string) => string]>): string {
  if (total <= 0) {
    return style.dim('░'.repeat(width));
  }
  let used = 0;
  let filled = '';
  for (const [count, color] of parts) {
    const cells = Math.min(width - used, Math.round(((count + 0) / total) * width));
    if (cells > 0) {
      filled += color('█'.repeat(cells));
      used += cells;
    }
  }
  return filled + style.dim('░'.repeat(Math.max(0, width - used)));
}

const SPARKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'];

/** A sparkline of the values, e.g. `▁▃▅█` – the highest value is the full block. */
export function sparkline(values: number[]): string {
  const max = Math.max(0, ...values);
  return values
    .map((value) => (max === 0 ? SPARKS[0] : SPARKS[Math.round((value / max) * (SPARKS.length - 1))]))
    .join('');
}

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

/** The COVA letters of the banner, one string per row (the app colours them with a gradient). */
export const LOGO = String.raw`
    ______ ____ _    __ ___
   / ____// __ \ |  / //   |
  / /    / / / / | / // /| |
 / /___ / /_/ /| |/ // ___ |
 \____/ \____/ |___//_/  |_|`
  .split('\n')
  .slice(1);

export const LOGO_WIDTH = Math.max(...LOGO.map((line) => line.length));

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
