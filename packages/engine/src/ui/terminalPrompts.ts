import readline from 'node:readline';

import { style, symbols } from './theme.js';

/**
 * COVA's terminal prompts on Node's readline: questions (`select`, `multiselect`, `text`, `confirm`), a `spinner`,
 * notes and log lines. A question resolves to its answer, or to {@link CANCEL} after Ctrl+C or the end of the input –
 * check with {@link isCancel}. Choices are numbered, so the prompts work in every terminal, also over SSH and in
 * VS Code's terminal, without React or a full-screen view (COVA Studio is the app; decision 0003).
 */

/** The answer of a cancelled question. */
export const CANCEL: unique symbol = Symbol('cova.cancel');
export type Cancel = typeof CANCEL;

export const isCancel = (value: unknown): value is Cancel => value === CANCEL;

export interface Option<T> {
  value: T;
  label?: string;
  hint?: string;
}

/** Refuses a text answer with a message (or an Error), or accepts it with `undefined`. */
export type Validate = (value: string | undefined) => string | Error | undefined;

export const marks = { open: '◆', answered: '◇', cancelled: '■', error: '▲' } as const;

let streams: { input: NodeJS.ReadableStream; output: NodeJS.WritableStream } = {
  input: process.stdin,
  output: process.stdout,
};

/** Other streams for the prompts – for tests; without arguments back to stdin / stdout. */
export function usePromptStreams(input?: NodeJS.ReadableStream, output?: NodeJS.WritableStream): void {
  reader?.rl.close();
  reader = undefined;
  buffered.length = 0;
  streams = { input: input ?? process.stdin, output: output ?? process.stdout };
}

const write = (text: string) => streams.output.write(text);

/**
 * Lines read but not asked for yet (pasted or piped ahead) – kept across questions. The reader is open only while a
 * question waits, so a finished command can exit.
 */
const buffered: string[] = [];
let reader: { rl: readline.Interface; waiting: Array<(line: string | Cancel) => void> } | undefined;
/** Inputs that ended (a pipe or file): no more answers come from them. */
const ended = new WeakSet<NodeJS.ReadableStream>();

function openReader() {
  if (reader) {
    return reader;
  }
  const input = streams.input as NodeJS.ReadableStream & { isTTY?: boolean };
  input.once('end', () => ended.add(input));
  const rl = readline.createInterface({ input, output: streams.output, terminal: Boolean(input.isTTY) });
  const current = { rl, waiting: [] as Array<(line: string | Cancel) => void> };
  rl.on('line', (line) => {
    const waiter = current.waiting.shift();
    if (waiter) {
      waiter(line);
    } else {
      buffered.push(line);
    }
  });
  const end = () => {
    if (reader === current) {
      reader = undefined;
    }
    current.waiting.splice(0).forEach((waiter) => waiter(CANCEL));
  };
  rl.on('SIGINT', () => {
    rl.close();
  });
  rl.on('close', end);
  reader = current;
  return current;
}

/** Closes the reader once no question waits any more (next tick, so a follow-up question keeps it). */
function release() {
  setImmediate(() => {
    if (reader && reader.waiting.length === 0) {
      const { rl } = reader;
      reader = undefined;
      rl.close();
    }
  });
}

/** One line of input; CANCEL on Ctrl+C or the end of the input. */
async function ask(prompt: string): Promise<string | Cancel> {
  write(prompt);
  const ahead = buffered.shift();
  if (ahead !== undefined) {
    return ahead;
  }
  if (ended.has(streams.input)) {
    return CANCEL;
  }
  const line = await new Promise<string | Cancel>((resolve) => openReader().waiting.push(resolve));
  release();
  return line;
}

const labelOf = <T>(option: Option<T>) => option.label ?? String(option.value);
const header = (message: string) => write(`${style.accent(marks.open)} ${message}\n`);
const answered = (message: string, summary: string) =>
  write(`${style.dim(marks.answered)} ${message} ${style.dim(`· ${summary}`)}\n`);
const cancelled = (message: string) =>
  write(`${style.dim(marks.cancelled)} ${message} ${style.dim('· cancelled')}\n`);
const problem = (message: string) => write(`  ${style.yellow(symbols.warn)} ${message}\n`);

function listOptions<T>(options: Option<T>[], chosen: (option: Option<T>) => boolean): void {
  const width = String(options.length).length;
  options.forEach((option, index) => {
    const mark = chosen(option) ? style.accent('●') : style.dim('○');
    const hint = option.hint ? style.dim(` – ${option.hint}`) : '';
    write(`  ${style.dim(String(index + 1).padStart(width))} ${mark} ${labelOf(option)}${hint}\n`);
  });
}

/** One of the options, by its number; Enter takes the initial value (or the first option). */
export async function select<T>(options: {
  message: string;
  options: Option<T>[];
  initialValue?: T;
}): Promise<T | Cancel> {
  const initial = Math.max(
    0,
    options.options.findIndex((option) => option.value === options.initialValue),
  );
  header(options.message);
  listOptions(options.options, (option) => option === options.options[initial]);
  for (;;) {
    const line = await ask(`  ${style.dim(`number [${initial + 1}]:`)} `);
    if (isCancel(line)) {
      cancelled(options.message);
      return CANCEL;
    }
    const index = line.trim() === '' ? initial : Number(line.trim()) - 1;
    const option = options.options[index];
    if (Number.isInteger(index) && option) {
      answered(options.message, labelOf(option));
      return option.value;
    }
    problem(`a number from 1 to ${options.options.length}`);
  }
}

/** Numbers of the options to take (`1 3`, `1,3`, `2-4`, `a` for all); Enter keeps the initial ones. */
export function parseChoice(line: string, count: number): number[] | undefined {
  const text = line.trim().toLowerCase();
  if (text === 'a' || text === 'all') {
    return Array.from({ length: count }, (_, index) => index);
  }
  const chosen = new Set<number>();
  for (const part of text.split(/[\s,]+/).filter(Boolean)) {
    const range = /^(\d+)(?:-(\d+))?$/.exec(part);
    if (!range) {
      return undefined;
    }
    const from = Number(range[1]);
    const to = Number(range[2] ?? range[1]);
    if (from < 1 || to > count || from > to) {
      return undefined;
    }
    for (let number = from; number <= to; number++) {
      chosen.add(number - 1);
    }
  }
  return [...chosen].sort((a, b) => a - b);
}

export async function multiselect<T>(options: {
  message: string;
  options: Option<T>[];
  initialValues?: T[];
  required?: boolean;
}): Promise<T[] | Cancel> {
  const initial = options.options.filter((option) => options.initialValues?.includes(option.value));
  header(options.message);
  listOptions(options.options, (option) => initial.includes(option));
  const keep = initial.length
    ? initial.map((option) => options.options.indexOf(option) + 1).join(' ')
    : 'none';
  for (;;) {
    const line = await ask(`  ${style.dim(`numbers, e.g. 1 3 or 2-4, a = all [${keep}]:`)} `);
    if (isCancel(line)) {
      cancelled(options.message);
      return CANCEL;
    }
    const chosen =
      line.trim() === ''
        ? initial.map((option) => options.options.indexOf(option))
        : parseChoice(line, options.options.length);
    if (!chosen) {
      problem(`numbers from 1 to ${options.options.length}`);
      continue;
    }
    if (chosen.length === 0 && options.required !== false) {
      problem('choose at least one');
      continue;
    }
    const values = chosen.map((index) => options.options[index]!);
    answered(options.message, values.map(labelOf).join(', ') || 'none');
    return values.map((option) => option.value);
  }
}

/** A line of text; Enter on an empty line takes `defaultValue`; `validate` can refuse it with a message. */
export async function text(options: {
  message: string;
  placeholder?: string;
  defaultValue?: string;
  initialValue?: string;
  validate?: Validate;
}): Promise<string | Cancel> {
  const fallback = options.defaultValue ?? options.initialValue;
  const hint = fallback ? ` [${fallback}]` : options.placeholder ? ` (${options.placeholder})` : '';
  for (;;) {
    const line = await ask(`${style.accent(marks.open)} ${options.message}${style.dim(hint)} `);
    if (isCancel(line)) {
      cancelled(options.message);
      return CANCEL;
    }
    const value = line.trim() === '' ? (fallback ?? '') : line.trim();
    const refused = options.validate?.(value);
    if (refused) {
      problem(refused instanceof Error ? refused.message : refused);
      continue;
    }
    return value;
  }
}

/** Yes or no; Enter takes the initial value (yes by default). */
export async function confirm(options: {
  message: string;
  initialValue?: boolean;
}): Promise<boolean | Cancel> {
  const initial = options.initialValue ?? true;
  for (;;) {
    const line = await ask(
      `${style.accent(marks.open)} ${options.message} ${style.dim(initial ? '[Y/n]' : '[y/N]')} `,
    );
    if (isCancel(line)) {
      cancelled(options.message);
      return CANCEL;
    }
    const value = line.trim().toLowerCase();
    if (value === '') {
      return initial;
    }
    if (['y', 'yes', 'j', 'ja'].includes(value)) {
      return true;
    }
    if (['n', 'no', 'nein'].includes(value)) {
      return false;
    }
    problem('y or n');
  }
}

const indent = (message: string) => message.split('\n').join('\n  ');

/** Log lines in the style of the questions, e.g. `log.warn('…')`. */
export const log = {
  message: (message: string, { symbol = style.dim('│') }: { symbol?: string } = {}) =>
    console.log(`${symbol} ${indent(message)}`),
  info: (message: string) => console.log(`${style.secondary(symbols.info)} ${indent(message)}`),
  success: (message: string) => console.log(`${style.green(symbols.ok)} ${indent(message)}`),
  step: (message: string) => console.log(`${style.dim(marks.answered)} ${indent(message)}`),
  warn: (message: string) => console.log(`${style.yellow(symbols.warn)} ${indent(message)}`),
  error: (message: string) => console.log(`${style.red(symbols.fail)} ${indent(message)}`),
};

export function intro(title: string): void {
  console.log(`${style.accent(marks.open)} ${title}`);
}

export function outro(message: string): void {
  console.log(`${style.dim(marks.answered)} ${message}\n`);
}

/** A note with a rule on the left, e.g. the preview of a run or the next steps after creating a project. */
export function note(message: string, title?: string): void {
  const bar = style.dim('│');
  const lines = [...(title ? [style.bold(title)] : []), ...message.split('\n')];
  console.log(lines.map((line) => `${bar} ${line}`).join('\n'));
}

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/**
 * A spinner for work that takes a moment: `start`, optionally `message`, then `stop`, `error` or `clear`. Without a
 * terminal it prints the start line only. With `onCancel`, Ctrl+C while it spins calls it (instead of ending the
 * process) and ends the spinner with `cancelMessage`.
 */
export function spinner({
  onCancel,
  cancelMessage = 'Cancelled',
}: { onCancel?: () => void; cancelMessage?: string } = {}) {
  const output = process.stdout;
  const animated = Boolean(output.isTTY);
  let timer: NodeJS.Timeout | undefined;
  let frame = 0;
  let text = '';
  let running = false;
  let cancelled = false;

  // Ctrl+C as a key (raw mode) – then no Ctrl+C signal reaches child processes on the same console (Copilot)
  const stdin = process.stdin;
  const raw = Boolean(onCancel && stdin.isTTY && !stdin.isRaw);
  const interrupt = () => {
    cancelled = true;
    finish(`${style.yellow(symbols.warn)} ${cancelMessage}`);
    onCancel?.();
  };
  const onKey = (data: Buffer | string) => {
    if (data.toString().includes('\u0003')) {
      interrupt();
    }
  };

  const draw = () => output.write(`\r\u001b[2K${style.accent(FRAMES[frame]!)} ${text}`);
  const finish = (line: string | undefined) => {
    if (!running) {
      return;
    }
    running = false;
    clearInterval(timer);
    process.off('SIGINT', interrupt);
    if (raw) {
      stdin.off('data', onKey);
      stdin.setRawMode(false);
      stdin.pause();
    }
    if (animated) {
      output.write('\r\u001b[2K');
    }
    if (line !== undefined) {
      output.write(`${line}\n`);
    }
  };

  return {
    start(message: string) {
      text = message;
      running = true;
      if (onCancel) {
        process.on('SIGINT', interrupt);
      }
      if (raw) {
        stdin.setRawMode(true);
        stdin.on('data', onKey);
        stdin.resume();
      }
      if (animated) {
        draw();
        timer = setInterval(() => {
          frame = (frame + 1) % FRAMES.length;
          draw();
        }, 80);
      } else {
        output.write(`${style.dim('…')} ${text}\n`);
      }
    },
    message(message: string) {
      text = message;
      if (animated && running) {
        draw();
      }
    },
    stop(message = text) {
      finish(`${style.green(symbols.ok)} ${message}`);
    },
    error(message = text) {
      finish(`${style.red(symbols.fail)} ${message}`);
    },
    /** Ends the spinner without a line. */
    clear() {
      finish(undefined);
    },
    /** Whether Ctrl+C ended it. */
    get isCancelled() {
      return cancelled;
    },
  };
}
