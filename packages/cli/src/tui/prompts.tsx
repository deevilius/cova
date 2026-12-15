import { Box, render, Text } from 'ink';
import type { ReactElement } from 'react';

import { style, symbols } from '../ui/theme.js';
import { Confirm } from './components/Confirm.js';
import { marks } from './components/Frame.js';
import { MultiSelect, type Option, Select } from './components/Select.js';
import { TextField, type Validate } from './components/TextField.js';

/**
 * COVA's prompts, rendered with Ink: questions (`select`, `multiselect`, `text`, `confirm`), a `spinner` and
 * log lines. A question resolves to its answer, or to {@link CANCEL} after Esc / Ctrl+C – check with
 * {@link isCancel}. Only loaded at a terminal (see `ui/prompts.ts`), so CI never loads React or Ink.
 */

/** The answer of a cancelled question. */
export const CANCEL: unique symbol = Symbol('cova.cancel');
export type Cancel = typeof CANCEL;

export const isCancel = (value: unknown): value is Cancel => value === CANCEL;

/** Renders a question until it is answered or cancelled; its last frame stays in the scrollback. */
async function ask<T>(question: (done: (result: { value: T } | undefined) => void) => ReactElement) {
  let answer: T | Cancel = CANCEL;
  const instance = render(
    question((result) => {
      answer = result ? result.value : CANCEL;
    }),
    { exitOnCtrlC: false, patchConsole: false },
  );
  await instance.waitUntilExit();
  return answer as T | Cancel;
}

/** Prints an element once (boxes, notes) and leaves it in the scrollback. */
function print(element: ReactElement): void {
  const instance = render(element, { patchConsole: false });
  instance.unmount();
}

export function select<T>(options: {
  message: string;
  options: Option<T>[];
  initialValue?: T;
}): Promise<T | Cancel> {
  return ask<T>((done) => <Select {...options} onDone={done} />);
}

export function multiselect<T>(options: {
  message: string;
  options: Option<T>[];
  initialValues?: T[];
  required?: boolean;
}): Promise<T[] | Cancel> {
  return ask<T[]>((done) => <MultiSelect {...options} onDone={done} />);
}

export function text(options: {
  message: string;
  placeholder?: string;
  defaultValue?: string;
  initialValue?: string;
  validate?: Validate;
}): Promise<string | Cancel> {
  return ask<string>((done) => <TextField {...options} onDone={done} />);
}

export function confirm(options: { message: string; initialValue?: boolean }): Promise<boolean | Cancel> {
  return ask<boolean>((done) => <Confirm {...options} onDone={done} />);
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

/** A framed note, e.g. the preview of a run or the next steps after creating a project. */
export function note(message: string, title?: string): void {
  print(
    <Box flexDirection="column" borderStyle="round" borderColor="gray" paddingX={1}>
      {title ? <Text>{style.bold(title)}</Text> : null}
      <Text>{message}</Text>
    </Box>,
  );
}

const FRAMES = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/**
 * A spinner for work that takes a moment: `start`, optionally `message`, then `stop`, `error` or `clear`. With
 * `onCancel`, Ctrl+C while it spins calls it (instead of ending the process) and ends the spinner with
 * `cancelMessage`.
 */
export function spinner({
  onCancel,
  cancelMessage = 'Cancelled',
}: { onCancel?: () => void; cancelMessage?: string } = {}) {
  let instance: ReturnType<typeof render> | undefined;
  let timer: NodeJS.Timeout | undefined;
  let frame = 0;
  let text = '';
  let cancelled = false;
  const interrupt = () => {
    cancelled = true;
    finish(`${style.yellow(symbols.warn)} ${cancelMessage}`);
    onCancel?.();
  };

  // Ctrl+C as a key (raw mode) – then no Ctrl+C signal reaches child processes on the same console (Copilot)
  const stdin = process.stdin;
  const raw = Boolean(onCancel && stdin.isTTY && !stdin.isRaw);
  const onKey = (data: Buffer | string) => {
    if (data.toString().includes('\u0003')) {
      interrupt();
    }
  };

  const draw = () => instance?.rerender(<Text>{`${style.accent(FRAMES[frame]!)} ${text}`}</Text>);
  const finish = (line: string | undefined) => {
    clearInterval(timer);
    process.off('SIGINT', interrupt);
    if (raw) {
      stdin.off('data', onKey);
      stdin.setRawMode(false);
      stdin.pause();
    }
    if (line === undefined) {
      instance?.clear();
    } else {
      instance?.rerender(<Text>{line}</Text>);
    }
    instance?.unmount();
    instance = undefined;
  };

  return {
    start(message: string) {
      text = message;
      instance = render(<Text>{`${style.accent(FRAMES[0]!)} ${text}`}</Text>, { patchConsole: false });
      if (onCancel) {
        process.on('SIGINT', interrupt);
      }
      if (raw) {
        stdin.setRawMode(true);
        stdin.on('data', onKey);
        stdin.resume();
      }
      timer = setInterval(() => {
        frame = (frame + 1) % FRAMES.length;
        draw();
      }, 80);
    },
    message(message: string) {
      text = message;
      draw();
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
