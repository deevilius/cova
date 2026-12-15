import type { AgentName } from '../../commands/agent.js';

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
  | 'log'
  | 'switch'
  | 'exit';

export interface MenuEntry {
  action: MenuAction;
  label: string;
  hint?: string;
  /** Pressing it chooses the entry at once. */
  key: string;
  /** The same as a command, e.g. `cova run`. */
  command?: string;
  /** The agent an `agent` entry opens. */
  agent?: AgentName;
}

/** One entry per COVA agent: [agent, label, key, shortcut of `cova ai`, hint]. */
const agentEntries: Array<[AgentName, string, string, string, string]> = [
  ['planner', 'Plan tests', 'l', 'plan', 'user story → test plan in specs-plan/'],
  ['generator', 'Write tests', 'w', 'write', 'plan or description → Screenplay code + specs'],
  ['healer', 'Fix a failing test', 'f', 'heal', 'test, app bug, environment or flaky?'],
  ['reviewer', 'Review changes', 'v', 'review', 'read-only review against the rulebook'],
  ['analyst', 'Check requirement', 'e', 'check', 'Confluence page → review comment with questions'],
  ['explorer', 'Explore the app', 'x', 'explore', 'find and reproduce bugs → report in specs-plan/'],
];

export interface MenuSection {
  title: string;
  entries: MenuEntry[];
}

export interface MenuContext {
  /** The command line of the last run, if it can be repeated. */
  lastCommand?: string;
}

/** The menu of the app: grouped, every entry with its own key – no submenus. */
export function menuSections({ lastCommand }: MenuContext = {}): MenuSection[] {
  return [
    {
      title: 'Test',
      entries: [
        ...(lastCommand
          ? [
              {
                action: 'repeat' as const,
                label: 'Repeat last run',
                hint: lastCommand,
                key: '.',
                command: lastCommand,
              },
            ]
          : []),
        {
          action: 'run',
          label: 'Run tests',
          hint: 'projects, stages, browsers, tags – preview before it starts',
          key: 'r',
          command: 'cova run',
        },
        {
          action: 'browse',
          label: 'Pick tests',
          hint: 'browse, filter by title or tag, run a selection',
          key: 'p',
          command: 'cova browse',
        },
        {
          action: 'report',
          label: 'Results',
          hint: 'last runs, failures, traces, reports',
          key: 'o',
          command: 'cova results',
        },
        {
          action: 'debug',
          label: 'Debug a test',
          hint: 'headed browser + Playwright Inspector',
          key: 'd',
          command: 'cova debug',
        },
      ],
    },
    {
      title: 'AI',
      entries: agentEntries.map(([agent, label, key, shortcut, hint]) => ({
        action: 'agent' as const,
        agent,
        label,
        hint,
        key,
        command: `cova ai ${shortcut}`,
      })),
    },
    {
      title: 'Tools',
      entries: [
        {
          action: 'list',
          label: 'Projects & tests',
          hint: 'stages, spec files and tests as a tree',
          key: 't',
          command: 'cova list --tests',
        },
        {
          action: 'ui',
          label: 'UI mode',
          hint: 'watch, filter and time-travel through tests',
          key: 'u',
          command: 'cova ui',
        },
        {
          action: 'record',
          label: 'Record selectors',
          hint: 'Playwright codegen on a stage',
          key: 'c',
          command: 'cova record',
        },
        {
          action: 'doctor',
          label: 'Check setup',
          hint: 'machine, stages, secrets',
          key: 'k',
          command: 'cova doctor --setup',
        },
        { action: 'new', label: 'Create …', hint: 'project, stage or spec', key: 'n', command: 'cova new' },
      ],
    },
    {
      title: 'Help',
      entries: [
        { action: 'docs', label: 'Docs', hint: 'offline in your browser', key: 'h', command: 'cova docs' },
        { action: 'log', label: 'Messages', hint: 'everything cova printed in this session', key: 'm' },
      ],
    },
    {
      title: '',
      entries: [
        {
          action: 'switch',
          label: 'Switch project',
          hint: 'project and stage of the session',
          key: 'P',
        },
        { action: 'exit', label: 'Exit', key: 'q' },
      ],
    },
  ];
}

export const entriesOf = (sections: MenuSection[]): MenuEntry[] =>
  sections.flatMap((section) => section.entries);

/** The entry of a key, if any: the exact key first (`P` switches the project), else case-insensitive. */
export function entryByKey(sections: MenuSection[], key: string): MenuEntry | undefined {
  const entries = entriesOf(sections);
  return (
    entries.find((entry) => entry.key === key) ?? entries.find((entry) => entry.key === key.toLowerCase())
  );
}
