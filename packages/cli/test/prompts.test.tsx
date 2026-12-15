import { EventEmitter } from 'node:events';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { stripAnsi } from '../src/ui/theme.js';

/** An invisible terminal for Ink: what is drawn lands in `frames`, `keys()` types into it. */
const terminal = vi.hoisted(() => {
  const frames: string[] = [];
  let pending: string | null = null;
  let stdin: EventEmitter | undefined;
  return {
    frames,
    reset() {
      frames.length = 0;
    },
    setStdin(value: EventEmitter) {
      stdin = value;
    },
    take() {
      const data = pending;
      pending = null;
      return data;
    },
    type(data: string) {
      pending = data;
      stdin?.emit('readable');
      stdin?.emit('data', data);
    },
  };
});

vi.mock('ink', async (importOriginal) => {
  const ink = await importOriginal<typeof import('ink')>();
  const { EventEmitter: Emitter } = await import('node:events');
  return {
    ...ink,
    render: (tree: Parameters<typeof ink.render>[0], options: Record<string, unknown> = {}) => {
      const stdout = Object.assign(new Emitter(), {
        columns: 100,
        write: (frame: string, ...rest: unknown[]) => {
          terminal.frames.push(frame);
          rest.find((arg): arg is () => void => typeof arg === 'function')?.();
          return true;
        },
      });
      const stdin = Object.assign(new Emitter(), {
        isTTY: true,
        setEncoding() {},
        setRawMode() {},
        resume() {},
        pause() {},
        ref() {},
        unref() {},
        read: () => terminal.take(),
      });
      terminal.setStdin(stdin);
      return ink.render(tree, { ...options, stdout, stdin, debug: true } as never);
    },
  };
});

const prompts = await import('../src/tui/prompts.js');

const settle = () => new Promise((resolve) => setTimeout(resolve, 30));
/** Types the keys one by one, waiting for Ink to react to each. */
async function keys(...sequence: string[]) {
  await settle();
  for (const key of sequence) {
    terminal.type(key);
    await settle();
  }
}
const screen = () => stripAnsi(terminal.frames.filter((frame) => frame.trim() !== '').at(-1) ?? '');

const DOWN = '\u001B[B';
const ENTER = '\r';
const ESC = '\u001B';

let logged: string[];
beforeEach(() => {
  terminal.reset();
  logged = [];
  vi.spyOn(console, 'log').mockImplementation((line: string = '') => void logged.push(stripAnsi(line)));
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('questions', () => {
  it('select resolves with the chosen value and leaves the answer in the scrollback', async () => {
    const answer = prompts.select({
      message: 'Which stage?',
      options: [
        { value: 'int', label: 'int' },
        { value: 'abn', label: 'abn', hint: 'acceptance' },
      ],
    });
    await keys(DOWN, ENTER);
    await expect(answer).resolves.toBe('abn');
    expect(screen()).toContain('Which stage? · abn');
  });

  it('multiselect resolves with the toggled values', async () => {
    const answer = prompts.multiselect({
      message: 'Which browsers?',
      options: ['chromium', 'firefox', 'webkit'].map((value) => ({ value })),
      initialValues: ['chromium'],
    });
    await keys(DOWN, ' ', ENTER);
    await expect(answer).resolves.toEqual(['chromium', 'firefox']);
  });

  it('text takes typed input, falls back to the default, and validates', async () => {
    const typed = prompts.text({ message: 'Name?' });
    await keys('s', 'h', 'o', 'p', ENTER);
    await expect(typed).resolves.toBe('shop');

    const fallback = prompts.text({ message: 'Page?', defaultValue: '/' });
    await keys(ENTER);
    await expect(fallback).resolves.toBe('/');

    const validated = prompts.text({
      message: 'URL?',
      validate: (value) => (value ? undefined : 'Required'),
    });
    await keys(ENTER);
    expect(screen()).toContain('Required');
    await keys('x', ENTER);
    await expect(validated).resolves.toBe('x');
  });

  it('confirm switches with the arrows', async () => {
    const answer = prompts.confirm({ message: 'Overwrite?', initialValue: false });
    await keys('\u001B[D', ENTER);
    await expect(answer).resolves.toBe(true);
  });

  it('resolves to CANCEL on Esc', async () => {
    const answer = prompts.select({ message: 'Which?', options: [{ value: 1 }] });
    await keys(ESC);
    const value = await answer;
    expect(prompts.isCancel(value)).toBe(true);
    expect(prompts.isCancel('int')).toBe(false);
    expect(screen()).toContain('cancelled');
  });
});

describe('output', () => {
  it('writes log lines, intro and outro with their marks', () => {
    prompts.intro('COVA online');
    prompts.log.message('first\nsecond');
    prompts.log.info('info');
    prompts.log.success('done');
    prompts.log.step('step');
    prompts.log.warn('careful');
    prompts.log.error('broken');
    prompts.outro('Bye');
    expect(logged).toEqual([
      '◆ COVA online',
      '│ first\n  second',
      '› info',
      '✔ done',
      '◇ step',
      '▲ careful',
      '✘ broken',
      '◇ Bye\n',
    ]);
  });

  it('draws a note in a frame', async () => {
    prompts.note('3 tests in int-chromium', 'This run');
    await settle();
    const drawn = stripAnsi(terminal.frames.join(''));
    expect(drawn).toContain('This run');
    expect(drawn).toContain('3 tests in int-chromium');
    expect(drawn).toContain('╭');
  });

  it('spins until stopped or failed', async () => {
    const spinner = prompts.spinner();
    spinner.start('Reading shop');
    spinner.message('Reading shop and api');
    await new Promise((resolve) => setTimeout(resolve, 120));
    spinner.stop();
    expect(stripAnsi(terminal.frames.join(''))).toContain('✔ Reading shop and api');

    const failing = prompts.spinner();
    failing.start('Listing tests');
    failing.error('Listing tests failed');
    expect(stripAnsi(terminal.frames.join(''))).toContain('✘ Listing tests failed');
  });

  it('takes Ctrl+C as a key at a terminal, so no signal reaches child processes', async () => {
    const stdin = process.stdin as NodeJS.ReadStream & { setRawMode?: (raw: boolean) => unknown };
    const saved = { isTTY: stdin.isTTY, isRaw: stdin.isRaw, setRawMode: stdin.setRawMode };
    const modes: boolean[] = [];
    Object.defineProperty(stdin, 'isTTY', { value: true, configurable: true });
    Object.defineProperty(stdin, 'isRaw', { value: false, configurable: true });
    stdin.setRawMode = (raw: boolean) => (modes.push(raw), stdin);
    try {
      const onCancel = vi.fn();
      const spinner = prompts.spinner({ onCancel, cancelMessage: 'Stopping the agent' });
      spinner.start('Thinking');
      expect(modes).toEqual([true]);
      stdin.emit('data', Buffer.from('x'));
      expect(onCancel).not.toHaveBeenCalled();
      stdin.emit('data', Buffer.from('\u0003'));
      expect(onCancel).toHaveBeenCalledOnce();
      expect(spinner.isCancelled).toBe(true);
      expect(modes).toEqual([true, false]);
      expect(stdin.listenerCount('data')).toBe(0);
      expect(stripAnsi(terminal.frames.join(''))).toContain('▲ Stopping the agent');
    } finally {
      Object.defineProperty(stdin, 'isTTY', { value: saved.isTTY, configurable: true });
      Object.defineProperty(stdin, 'isRaw', { value: saved.isRaw, configurable: true });
      stdin.setRawMode = saved.setRawMode;
    }
  });
});
