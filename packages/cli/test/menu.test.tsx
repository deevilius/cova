import { render } from 'ink-testing-library';
import { describe, expect, it, vi } from 'vitest';

import { MenuApp } from '../src/tui/menu/MenuApp.js';
import { entriesOf, entryByKey, menuSections } from '../src/tui/menu/model.js';
import { stripAnsi } from '../src/ui/theme.js';

describe('menu model', () => {
  it('offers repeat and switch only when there is something to repeat or switch', () => {
    const plain = entriesOf(menuSections({ scoped: false })).map((entry) => entry.action);
    expect(plain).not.toContain('repeat');
    expect(plain).not.toContain('switch');
    const full = entriesOf(menuSections({ scoped: true, lastCommand: 'cova run -s int' }));
    expect(full[0]).toMatchObject({ action: 'repeat', hint: 'cova run -s int', key: '.' });
    expect(full.map((entry) => entry.action)).toContain('switch');
  });

  it('gives every entry its own key', () => {
    const keys = entriesOf(menuSections({ scoped: true, lastCommand: 'x' })).map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(entryByKey(menuSections({ scoped: false }), 'R')?.action).toBe('run');
    expect(entryByKey(menuSections({ scoped: false }), 'x')).toBeUndefined();
  });
});

const settle = () => new Promise((resolve) => setTimeout(resolve, 40));
const lastFrame = (frames: string[]) => stripAnsi(frames.filter((frame) => frame.trim() !== '').at(-1) ?? '');

function menu(status = {}) {
  const onDone = vi.fn();
  const view = render(
    <MenuApp
      sections={menuSections({ scoped: true, lastCommand: 'cova run -p shop --stage int' })}
      status={status}
      onDone={onDone}
    />,
  );
  return { ...view, onDone };
}

describe('MenuApp', () => {
  it('shows all groups on one page with keys, the session and the last run', async () => {
    const { frames } = menu({ project: 'shop', stage: 'int', lastRun: '✔ shop · int  ✔ 10' });
    await settle();
    const frame = lastFrame(frames);
    expect(frame).toContain('project shop · stage int');
    expect(frame).toMatch(/TEST\s+❯ \. Repeat the last run +cova run -p shop --stage int/);
    expect(frame).toMatch(/r Run tests/);
    expect(frame).toContain('TOOLS');
    expect(frame).toMatch(/k Check setup/);
    expect(frame).toContain('HELP');
    expect(frame).toMatch(/w Switch project \/ stage/);
    expect(frame).toContain('Last run  ✔ shop · int  ✔ 10');
    // hints only for the entry under the cursor
    expect(frame).not.toContain('Playwright codegen on a stage');
  });

  it('chooses an entry by its key', async () => {
    const { frames, stdin, onDone } = menu();
    await settle();
    stdin.write('p');
    await settle();
    expect(onDone).toHaveBeenCalledWith({ value: 'browse' });
    expect(lastFrame(frames)).toContain('What do you want to do? · Pick tests');
  });

  it('moves with the arrows, chooses with Enter and toggles the help with ?', async () => {
    const { frames, stdin, onDone } = menu();
    await settle();
    stdin.write('?');
    await settle();
    expect(lastFrame(frames)).toContain('Every entry has a key');
    stdin.write('\u001B[A'); // up from the first entry wraps to Exit
    await settle();
    stdin.write('\r');
    await settle();
    expect(onDone).toHaveBeenCalledWith({ value: 'exit' });
  });

  it('ends without a choice on Esc', async () => {
    const { stdin, onDone } = menu();
    await settle();
    stdin.write('\u001B');
    await settle();
    expect(onDone).toHaveBeenCalledWith(undefined);
  });
});
