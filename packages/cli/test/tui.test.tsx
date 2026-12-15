import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';

import { Confirm } from '../src/tui/components/Confirm.js';
import { MultiSelect, Select, visibleWindow } from '../src/tui/components/Select.js';
import { TextField } from '../src/tui/components/TextField.js';
import { stripAnsi } from '../src/ui/theme.js';

const keys = { enter: '\r', down: '\u001B[B', up: '\u001B[A', escape: '\u001B', backspace: '\u007F' };

/** Lets Ink process the input and re-render. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

async function type(stdin: { write: (data: string) => void }, ...inputs: string[]) {
  for (const input of inputs) {
    stdin.write(input);
    await settle();
  }
}

/** The last frame Ink drew – after a question ends, the line that stays in the scrollback. */
const frame = (frames: string[]) => stripAnsi(frames.filter((drawn) => drawn.trim() !== '').at(-1) ?? '');

const options = [
  { value: 'run', label: 'Run tests', hint: 'pick project and stage' },
  { value: 'report', label: 'Open a report' },
  { value: 'exit', label: 'Exit' },
];

describe('Select', () => {
  it('moves with the arrow keys and answers with the chosen value', async () => {
    const done = vi.fn();
    const { stdin, frames } = render(<Select message="What now?" options={options} onDone={done} />);
    await settle();
    expect(frame(frames)).toContain('❯ ● Run tests  pick project and stage');

    await type(stdin, keys.down, keys.enter);
    expect(done).toHaveBeenCalledWith({ value: 'report' });
    expect(frame(frames)).toBe('◇ What now? · Open a report');
  });

  it('starts at the initial value and wraps around', async () => {
    const done = vi.fn();
    const { stdin } = render(<Select message="m" options={options} initialValue="exit" onDone={done} />);
    await settle();
    await type(stdin, keys.down, keys.enter);
    expect(done).toHaveBeenCalledWith({ value: 'run' });
  });

  it('is cancelled with Esc', async () => {
    const done = vi.fn();
    const { stdin, frames } = render(<Select message="What now?" options={options} onDone={done} />);
    await settle();
    await type(stdin, keys.escape);
    expect(done).toHaveBeenCalledWith(undefined);
    expect(frame(frames)).toBe('■ What now? · cancelled');
  });

  it('scrolls long lists around the cursor', () => {
    expect(visibleWindow(5, 4)).toEqual([0, 5]);
    expect(visibleWindow(30, 0)).toEqual([0, 10]);
    expect(visibleWindow(30, 15)).toEqual([10, 20]);
    expect(visibleWindow(30, 29)).toEqual([20, 30]);
  });
});

describe('MultiSelect', () => {
  it('toggles with Space and answers with all selected values', async () => {
    const done = vi.fn();
    const { stdin, frames } = render(
      <MultiSelect message="Browsers" options={options} initialValues={['exit']} onDone={done} />,
    );
    await settle();
    await type(stdin, ' ', keys.enter);
    expect(done).toHaveBeenCalledWith({ value: ['run', 'exit'] });
    expect(frame(frames)).toBe('◇ Browsers · Run tests, Exit');
  });

  it('refuses an empty answer when one is required', async () => {
    const done = vi.fn();
    const { stdin, frames } = render(<MultiSelect message="Tags" options={options} required onDone={done} />);
    await settle();
    await type(stdin, keys.enter);
    expect(done).not.toHaveBeenCalled();
    expect(frame(frames)).toContain('Choose at least one (Space)');

    await type(stdin, 'a', keys.enter);
    expect(done).toHaveBeenCalledWith({ value: ['run', 'report', 'exit'] });
  });
});

describe('TextField', () => {
  it('takes typed text, with backspace', async () => {
    const done = vi.fn();
    const { stdin } = render(<TextField message="Name" onDone={done} />);
    await settle();
    await type(stdin, 'shopx', keys.backspace, keys.enter);
    expect(done).toHaveBeenCalledWith({ value: 'shop' });
  });

  it('uses the default value for an empty answer', async () => {
    const done = vi.fn();
    const { stdin, frames } = render(
      <TextField message="Path" placeholder="/" defaultValue="/" onDone={done} />,
    );
    await settle();
    expect(frame(frames)).toContain('❯ /');
    await type(stdin, keys.enter);
    expect(done).toHaveBeenCalledWith({ value: '/' });
  });

  it('shows the validation message and waits for a valid value', async () => {
    const done = vi.fn();
    const validate = (value: string | undefined) =>
      value?.startsWith('https://') ? undefined : 'Use https://';
    const { stdin, frames } = render(<TextField message="URL" validate={validate} onDone={done} />);
    await settle();
    await type(stdin, 'ftp://x', keys.enter);
    expect(done).not.toHaveBeenCalled();
    expect(frame(frames)).toContain('▲ Use https://');
  });
});

describe('Confirm', () => {
  it('answers with y / n and Enter', async () => {
    const done = vi.fn();
    const { stdin, frames } = render(<Confirm message="Overwrite?" initialValue={false} onDone={done} />);
    await settle();
    await type(stdin, keys.enter);
    expect(done).toHaveBeenCalledWith({ value: false });
    expect(frame(frames)).toBe('◇ Overwrite? · No');

    const yes = vi.fn();
    const second = render(<Confirm message="Post?" onDone={yes} />);
    await settle();
    await type(second.stdin, 'y');
    expect(yes).toHaveBeenCalledWith({ value: true });
  });
});
