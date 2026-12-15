/** Everything the menu can do. */
export type MenuAction =
  | 'repeat'
  | 'run'
  | 'browse'
  | 'report'
  | 'debug'
  | 'ui'
  | 'record'
  | 'list'
  | 'doctor'
  | 'new'
  | 'agent'
  | 'docs'
  | 'switch'
  | 'exit';

export interface MenuEntry {
  action: MenuAction;
  label: string;
  hint?: string;
  /** Pressing it chooses the entry at once. */
  key: string;
}

export interface MenuSection {
  title: string;
  entries: MenuEntry[];
}

export interface MenuContext {
  /** The command line of the last run, if it can be repeated. */
  lastCommand?: string;
  /** Whether a project or stage is chosen for this menu session (then it can be switched). */
  scoped: boolean;
}

/** The menu: one page, grouped, every entry with its own key – no submenus. */
export function menuSections({ lastCommand, scoped }: MenuContext): MenuSection[] {
  return [
    {
      title: 'Test',
      entries: [
        ...(lastCommand
          ? [{ action: 'repeat' as const, label: 'Repeat the last run', hint: lastCommand, key: '.' }]
          : []),
        { action: 'run', label: 'Run tests', hint: 'project, stage – preview before it starts', key: 'r' },
        {
          action: 'browse',
          label: 'Pick tests',
          hint: 'browse, filter by title or tag, run a selection',
          key: 'p',
        },
        {
          action: 'report',
          label: 'Results & reports',
          hint: 'last runs, failures, traces, reports',
          key: 'o',
        },
        { action: 'debug', label: 'Debug a test', hint: 'headed browser + Playwright Inspector', key: 'd' },
      ],
    },
    {
      title: 'Tools',
      entries: [
        {
          action: 'ui',
          label: 'Open UI mode',
          hint: 'watch, filter and time-travel through tests',
          key: 'u',
        },
        { action: 'record', label: 'Record selectors', hint: 'Playwright codegen on a stage', key: 'c' },
        { action: 'list', label: 'Show projects & tests', key: 'l' },
        { action: 'doctor', label: 'Check setup', hint: 'machine, stages, secrets', key: 'k' },
        { action: 'new', label: 'Create …', hint: 'project, stage or spec', key: 'n' },
      ],
    },
    {
      title: 'Help',
      entries: [
        {
          action: 'agent',
          label: 'Ask an AI agent',
          hint: 'plan, write, heal, review, check, explore',
          key: 'a',
        },
        { action: 'docs', label: 'Read the docs', hint: 'offline in your browser', key: 'h' },
      ],
    },
    {
      title: '',
      entries: [
        ...(scoped ? [{ action: 'switch' as const, label: 'Switch project / stage', key: 'w' }] : []),
        { action: 'exit', label: 'Exit', key: 'q' },
      ],
    },
  ];
}

export const entriesOf = (sections: MenuSection[]): MenuEntry[] =>
  sections.flatMap((section) => section.entries);

/** The entry of a key, if any (case-insensitive). */
export function entryByKey(sections: MenuSection[], key: string): MenuEntry | undefined {
  return entriesOf(sections).find((entry) => entry.key === key.toLowerCase());
}
