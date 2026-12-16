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
    const keys = entriesOf(menuSections({ lastCommand: 'x' }))
      .filter((entry) => !entry.soon)
      .map((entry) => entry.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every(Boolean)).toBe(true);
    expect(entryByKey(menuSections(), 'R')?.action).toBe('run');
    expect(entryByKey(menuSections(), 't')?.action).toBe('list');
    expect(entryByKey(menuSections(), 'z')).toBeUndefined();
    // P (upper case) switches the project, p picks tests
    expect(entryByKey(menuSections(), 'P')?.action).toBe('switch');
    expect(entryByKey(menuSections(), 'p')?.action).toBe('browse');
  });

  it('splits the agents into automation and manual testing', () => {
    const section = (title: string) => menuSections().find((candidate) => candidate.title === title)!;
    const rows = (title: string) =>
      section(title).entries.map((entry) => [entry.agent ?? entry.label, entry.key, entry.command]);
    expect(rows('AI · Automation')).toEqual([
      ['planner', 'l', 'cova ai plan'],
      ['generator', 'w', 'cova ai write'],
      ['healer', 'f', 'cova ai heal'],
      ['reviewer', 'v', 'cova ai review'],
      ['explorer', 'x', 'cova ai explore'],
    ]);
    // announced agents: no key, no command
    expect(rows('AI · Manual')).toEqual([
      ['analyst', 'e', 'cova ai check'],
      ['Manual tests', '', undefined],
      ['Write Gherkin', '', undefined],
    ]);
    expect(section('AI · Manual').entries.filter((entry) => entry.soon)).toHaveLength(2);
    expect(section('AI · Automation').short).toBe('Automation');
    expect(menuSections().map((candidate) => candidate.title)).toEqual([
      'Test',
      'AI · Automation',
      'AI · Manual',
      'Tools',
      'Help',
      '',
    ]);
    expect(entryByKey(menuSections(), '')).toBeUndefined();
  });

  it('names the command behind every screen', () => {
    const entries = entriesOf(menuSections()).filter(
      (entry) => !['log', 'switch', 'soon', 'exit'].includes(entry.action),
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
