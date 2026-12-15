import { Box, Text, useInput } from 'ink';
import { Fragment, useState } from 'react';

import { pad, style } from '../../ui/theme.js';
import { Frame, isCancelKey, type Outcome } from '../components/Frame.js';
import { entriesOf, entryByKey, type MenuAction, type MenuSection } from './model.js';

export interface MenuStatus {
  /** Project and stage of this menu session, if chosen. */
  project?: string;
  stage?: string;
  /** One line about the most recent run, e.g. `✔ shop · int  ✔ 10  5.9s  4 min ago`. */
  lastRun?: string;
}

const HELP = [
  'Every entry has a key – press it to start right away, or move with ↑↓ and press Enter.',
  'In a question, Esc or Ctrl+C brings you back here; q or Esc here ends cova.',
  'The project and stage you choose are kept while the menu is open (w switches them).',
  `Everything here is also a command: ${style.secondary('cova help')} lists them, ${style.secondary('cova docs start')} explains COVA.`,
];

/**
 * The main menu of `cova`: all actions on one page in groups, each with its own key, the project and stage of the
 * session, the most recent run, and a help panel on `?`.
 */
export function MenuApp({
  sections,
  status = {},
  onDone,
}: {
  sections: MenuSection[];
  status?: MenuStatus;
  onDone: (result: { value: MenuAction } | undefined) => void;
}) {
  const entries = entriesOf(sections);
  const [cursor, setCursor] = useState(0);
  const [help, setHelp] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>({ state: 'open' });
  const labelWidth = Math.max(...entries.map((entry) => entry.label.length));

  const choose = (index: number) => {
    const entry = entries[index]!;
    onDone({ value: entry.action });
    setOutcome({ state: 'answered', summary: entry.label });
  };

  useInput(
    (input, key) => {
      if (isCancelKey(input, key)) {
        onDone(undefined);
        setOutcome({ state: 'cancelled' });
      } else if (key.upArrow) {
        setCursor((index) => (index - 1 + entries.length) % entries.length);
      } else if (key.downArrow) {
        setCursor((index) => (index + 1) % entries.length);
      } else if (key.return) {
        choose(cursor);
      } else if (input === '?') {
        setHelp((current) => !current);
      } else {
        const entry = entryByKey(sections, input);
        if (entry) {
          choose(entries.indexOf(entry));
        }
      }
    },
    { isActive: outcome.state === 'open' },
  );

  const scope = [
    status.project ? `project ${style.bold(status.project)}` : '',
    status.stage ? `stage ${style.bold(status.stage)}` : '',
  ]
    .filter(Boolean)
    .join(style.dim(' · '));
  const active = entries[cursor];

  return (
    <Frame
      message="What do you want to do?"
      outcome={outcome}
      hint={`↑↓ move · Enter or key choose · ? ${help ? 'hide help' : 'help'} · q quit`}
    >
      {scope ? <Text>{style.dim(scope)}</Text> : null}
      {sections.map((section, sectionIndex) => (
        <Fragment key={sectionIndex}>
          <Box marginTop={sectionIndex === 0 && !scope ? 0 : 1}>
            {section.title ? <Text>{style.dim(section.title.toUpperCase())}</Text> : null}
          </Box>
          {section.entries.map((entry) => {
            const isActive = entry === active;
            return (
              <Text key={entry.action} wrap="truncate-end">
                {isActive ? style.secondary('❯ ') : '  '}
                {style.accent(entry.key)}{' '}
                {isActive ? style.bold(pad(entry.label, labelWidth)) : pad(entry.label, labelWidth)}
                {isActive && entry.hint ? `  ${style.dim(entry.hint)}` : ''}
              </Text>
            );
          })}
        </Fragment>
      ))}
      {status.lastRun ? (
        <Box marginTop={1}>
          <Text wrap="truncate-end">
            {style.dim('Last run  ')}
            {status.lastRun}
          </Text>
        </Box>
      ) : null}
      {help ? (
        <Box marginTop={1} borderStyle="round" borderColor="gray" paddingX={1} flexDirection="column">
          {HELP.map((line, index) => (
            <Text key={index}>{line}</Text>
          ))}
        </Box>
      ) : null}
    </Frame>
  );
}
