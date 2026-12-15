import { describe, expect, it } from 'vitest';

import { entriesOf, entryByKey, menuSections } from '../src/tui/menu/model.js';

describe('menu model', () => {
  it('offers to repeat the last run only when there is one', () => {
    const plain = entriesOf(menuSections()).map((entry) => entry.action);
    expect(plain).not.toContain('repeat');
    const full = entriesOf(menuSections({ lastCommand: 'cova run -s int' }));
    expect(full[0]).toMatchObject({
      action: 'repeat',
      hint: 'cova run -s int',
      key: '.',
      command: 'cova run -s int',
    });
  });

  it('gives every entry its own key', () => {
    const keys = entriesOf(menuSections({ lastCommand: 'x' })).map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(entryByKey(menuSections(), 'R')?.action).toBe('run');
    expect(entryByKey(menuSections(), 't')?.action).toBe('list');
    expect(entryByKey(menuSections(), 'z')).toBeUndefined();
    // P (upper case) switches the project, p picks tests
    expect(entryByKey(menuSections(), 'P')?.action).toBe('switch');
    expect(entryByKey(menuSections(), 'p')?.action).toBe('browse');
  });

  it('lists every agent in the AI section', () => {
    const ai = menuSections().find((section) => section.title === 'AI')!;
    expect(ai.entries.map((entry) => [entry.agent, entry.key, entry.command])).toEqual([
      ['planner', 'l', 'cova ai plan'],
      ['generator', 'w', 'cova ai write'],
      ['healer', 'f', 'cova ai heal'],
      ['reviewer', 'v', 'cova ai review'],
      ['analyst', 'e', 'cova ai check'],
      ['explorer', 'x', 'cova ai explore'],
    ]);
    expect(menuSections().map((section) => section.title)).toEqual(['Test', 'AI', 'Tools', 'Help', '']);
  });

  it('names the command behind every screen', () => {
    const entries = entriesOf(menuSections()).filter(
      (entry) => !['log', 'switch', 'exit'].includes(entry.action),
    );
    expect(entries.every((entry) => entry.command?.startsWith('cova '))).toBe(true);
  });

  it('leaves S and the keys of the app free', () => {
    const keys = entriesOf(menuSections({ lastCommand: 'x' })).map((entry) => entry.key);
    for (const key of ['?', ':', 'S']) {
      expect(keys).not.toContain(key);
    }
  });
});
