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
  | 'soon'
  | 'exit';

export interface MenuEntry {
  action: MenuAction;
  label: string;
  hint?: string;
  /** Pressing it chooses the entry at once; empty for entries that are not there yet ({@link MenuEntry.soon}). */
  key: string;
  /** The same as a command, e.g. `cova run`. */
  command?: string;
  /** The agent an `agent` entry opens. */
  agent?: AgentName;
  /** Announced, not there yet: shown greyed out, choosing it only says so. */
  soon?: boolean;
}

/** One entry per COVA agent: [agent, label, key, shortcut of `cova ai`, hint]. */
type AgentEntry = [AgentName, string, string, string, string];

/** Agents that work on automated tests. */
const automationAgents: AgentEntry[] = [
  ['planner', 'Plan tests', 'l', 'plan', 'user story → test plan in qa/features/'],
  ['generator', 'Write tests', 'w', 'write', 'plan or description → Screenplay code + specs'],
  ['healer', 'Fix tests', 'f', 'heal', 'test, app bug, environment or flaky?'],
  ['reviewer', 'Review changes', 'v', 'review', 'read-only review against the rulebook'],
  ['explorer', 'Explore the app', 'x', 'explore', 'find and reproduce bugs → report in qa/sessions/'],
];

/** Agents for manual testing work. */
const manualAgents: AgentEntry[] = [
  ['analyst', 'Check requirements', 'e', 'check', 'Confluence page → review comment with questions'],
];

const agentEntry = ([agent, label, key, shortcut, hint]: AgentEntry): MenuEntry => ({
  action: 'agent',
  agent,
  label,
  hint,
  key,
  command: `cova ai ${shortcut}`,
});

/** Announced agents for manual testing, not there yet. */
const soonEntries: MenuEntry[] = [
  {
    action: 'soon',
    label: 'Manual tests',
    hint: 'manual test cases from a requirement – coming soon',
    key: '',
    soon: true,
  },
  {
    action: 'soon',
    label: 'Write Gherkin',
    hint: 'Gherkin scenarios from a requirement – coming soon',
    key: '',
    soon: true,
  },
];

export interface MenuSection {
  title: string;
  /** Title in the narrow menu, where the full one would be cut off. */
  short?: string;
  entries: MenuEntry[];
}

export interface MenuContext {
  /** The command line of the last run, if it can be repeated. */
  lastCommand?: string;
  /** Show the announced agents (default); left out when the menu has no room for them. */
  soon?: boolean;
}

/** The menu of the app: grouped, every entry with its own key – no submenus. */
export function menuSections({ lastCommand, soon = true }: MenuContext = {}): MenuSection[] {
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
    { title: 'AI · Automation', short: 'Automation', entries: automationAgents.map(agentEntry) },
    {
      title: 'AI · Manual',
      short: 'Manual',
      entries: [...manualAgents.map(agentEntry), ...(soon ? soonEntries : [])],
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
  if (!key) {
    return undefined;
  }
  const entries = entriesOf(sections).filter((entry) => entry.key);
  return (
    entries.find((entry) => entry.key === key) ?? entries.find((entry) => entry.key === key.toLowerCase())
  );
}
