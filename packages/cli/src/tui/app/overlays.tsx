import { Box, Text, useInput } from 'ink';
import { type ReactNode, useState } from 'react';

import { pad, style, themedColor } from '../../ui/theme.js';
import { visibleWindow } from '../components/Select.js';
import { type Choice, filterChoices, labelOf } from './form/model.js';
import type { ConfirmRequest } from './model.js';
import { type PaletteItem, searchPalette } from './palette.js';

const printable = (input: string, key: { ctrl: boolean; meta: boolean }) =>
  Boolean(input) && !key.ctrl && !key.meta && [...input].every((char) => char >= ' ');

/** A framed dialog in the content area. */
export function Dialog({
  title,
  color = 'cyan',
  width,
  children,
}: {
  title: string;
  color?: string;
  width?: number;
  children: ReactNode;
}) {
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={themedColor(color)}
      paddingX={1}
      width={width}
    >
      <Text>{style.bold(title)}</Text>
      <Box flexDirection="column" marginTop={1}>
        {children}
      </Box>
    </Box>
  );
}

/** A list to pick one entry from; typing filters, Enter picks, Esc closes. */
export function PickList({
  title,
  options,
  initial,
  rows,
  onPick,
  onClose,
}: {
  title: string;
  options: Choice[];
  initial?: string;
  rows: number;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const [filter, setFilter] = useState('');
  const [cursor, setCursor] = useState(() =>
    Math.max(
      0,
      options.findIndex((option) => option.value === initial),
    ),
  );
  const shown = filterChoices(options, filter);
  const current = Math.min(cursor, Math.max(0, shown.length - 1));

  useInput((input, key) => {
    if (key.escape) {
      if (filter) {
        setFilter('');
      } else {
        onClose();
      }
    } else if (key.upArrow) {
      setCursor(Math.max(0, current - 1));
    } else if (key.downArrow) {
      setCursor(Math.min(shown.length - 1, current + 1));
    } else if (key.return) {
      const option = shown[current];
      if (option) {
        onPick(option.value);
      }
    } else if (key.backspace || key.delete) {
      setFilter(filter.slice(0, -1));
      setCursor(0);
    } else if (printable(input, key)) {
      setFilter(filter + input);
      setCursor(0);
    }
  });

  const [start, end] = visibleWindow(shown.length, current, rows);
  return (
    <Dialog title={title}>
      <Text>
        {style.dim('Filter ')}
        {filter ? style.bold(filter) : style.dim('type to filter')}
        {style.accent('▌')}
      </Text>
      {shown.length === 0 ? <Text>{style.yellow('Nothing matches.')}</Text> : null}
      {shown.slice(start, end).map((option, offset) => {
        const active = start + offset === current;
        const label = option.danger ? style.red(labelOf(option)) : labelOf(option);
        return (
          <Text key={option.value} wrap="truncate-end">
            {active ? style.secondary('❯ ') : '  '}
            {active ? style.bold(label) : label}
            {option.hint ? style.dim(`  ${option.hint}`) : ''}
          </Text>
        );
      })}
      <Box marginTop={1}>
        <Text>{style.dim('↑↓ move · Enter choose · Esc close')}</Text>
      </Box>
    </Dialog>
  );
}

/** Yes / no – or, for production, the stage name typed out. */
export function ConfirmDialog({
  request,
  onAnswer,
}: {
  request: ConfirmRequest;
  onAnswer: (yes: boolean) => void;
}) {
  const [typed, setTyped] = useState('');
  const [yes, setYes] = useState(false);
  const [error, setError] = useState<string>();

  useInput((input, key) => {
    if (key.escape || (key.ctrl && input === 'c')) {
      onAnswer(false);
      return;
    }
    if (request.expect !== undefined) {
      if (key.return) {
        if (typed.trim() === request.expect) {
          onAnswer(true);
        } else if (typed.trim() === '') {
          onAnswer(false);
        } else {
          setError(`"${typed.trim()}" is not "${request.expect}"`);
        }
      } else if (key.backspace || key.delete) {
        setTyped(typed.slice(0, -1));
        setError(undefined);
      } else if (printable(input, key)) {
        setTyped(typed + input);
        setError(undefined);
      }
      return;
    }
    if (key.leftArrow || key.rightArrow || key.tab) {
      setYes(!yes);
    } else if (['y', 'j'].includes(input.toLowerCase())) {
      onAnswer(true);
    } else if (input.toLowerCase() === 'n') {
      onAnswer(false);
    } else if (key.return) {
      onAnswer(yes);
    }
  });

  const choice = (label: string, active: boolean) =>
    active ? style.secondary(`● ${label}`) : style.dim(`○ ${label}`);
  return (
    <Dialog title={request.title} color={request.danger ? 'red' : 'cyan'}>
      <Text>{request.message}</Text>
      <Box marginTop={1} flexDirection="column">
        {request.expect !== undefined ? (
          <>
            <Text>
              {style.dim(`Type ${style.bold(request.expect)} to continue, Enter on empty cancels: `)}
              {typed}
              {style.secondary('▏')}
            </Text>
            {error ? <Text>{style.yellow(`▲ ${error}`)}</Text> : null}
          </>
        ) : (
          <Text>
            {choice('Yes', yes)} {style.dim('/')} {choice('No', !yes)}
            {style.dim('   y/n · ←→ · Enter · Esc')}
          </Text>
        )}
      </Box>
    </Dialog>
  );
}

/** Ctrl+P or `:` – every screen and action, found by typing a few letters of it. */
export function Palette({
  items,
  rows,
  onRun,
  onClose,
}: {
  items: PaletteItem[];
  rows: number;
  onRun: (id: string) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const shown = searchPalette(items, query);
  const current = Math.min(cursor, Math.max(0, shown.length - 1));

  useInput((input, key) => {
    if (key.escape) {
      onClose();
    } else if (key.upArrow) {
      setCursor(Math.max(0, current - 1));
    } else if (key.downArrow) {
      setCursor(Math.min(shown.length - 1, current + 1));
    } else if (key.return) {
      const item = shown[current];
      if (item) {
        onRun(item.id);
      }
    } else if (key.backspace || key.delete) {
      setQuery(query.slice(0, -1));
      setCursor(0);
    } else if (printable(input, key)) {
      setQuery(query + input);
      setCursor(0);
    }
  });

  const groupWidth = Math.max(0, ...items.map((item) => item.group.length));
  const [start, end] = visibleWindow(shown.length, current, rows);
  return (
    <Dialog title="Command palette">
      <Text>
        {style.accent('› ')}
        {query ? style.bold(query) : style.dim('type a few letters – run, results, docs reports, heal …')}
        {style.accent('▌')}
      </Text>
      <Box flexDirection="column" marginTop={1}>
        {shown.length === 0 ? <Text>{style.yellow('Nothing matches.')}</Text> : null}
        {shown.slice(start, end).map((item, offset) => {
          const active = start + offset === current;
          return (
            <Text key={item.id} wrap="truncate-end">
              {active ? style.secondary('❯ ') : '  '}
              {style.dim(pad(item.group, groupWidth))} {active ? style.bold(item.label) : item.label}
              {item.command ? style.dim(`  ${item.command}`) : ''}
            </Text>
          );
        })}
      </Box>
      <Box marginTop={1}>
        <Text>{style.dim('↑↓ move · Enter run · Esc close')}</Text>
      </Box>
    </Dialog>
  );
}

const HELP: Array<[string, string]> = [
  ['Menu', '↑↓ move, Enter or the letter of an entry opens it, Tab goes to the open screen'],
  ['Screens', 'Esc goes back to the menu; the status bar shows the keys of the screen'],
  ['Forms', 'Tab / ↑↓ next field, ←→ and Space choose, a all, Enter starts'],
  ['Session', 'cova works in one project and stage: P in the menu switches the project, S the stage'],
  ['Palette', ': in the menu or Ctrl+P anywhere: every screen and action by name'],
  ['Running', 'one task at a time; Ctrl+C stops it, Ctrl+C in the idle menu ends cova'],
  ['Terminal', 'Debug, UI mode, Record and traces take over the terminal and come back here'],
  ['Reports', 'open in the browser; their servers run until cova ends'],
  ['Commands', 'everything is also a command: cova help lists them, cova docs start explains COVA'],
];

export function HelpDialog({ onClose }: { onClose: () => void }) {
  useInput((input, key) => {
    if (key.escape || key.return || input === '?' || input === 'q') {
      onClose();
    }
  });
  const width = Math.max(...HELP.map(([title]) => title.length));
  return (
    <Dialog title="Help">
      {HELP.map(([title, text]) => (
        <Text key={title}>
          {style.accent(pad(title, width))} {text}
        </Text>
      ))}
      <Box marginTop={1}>
        <Text>{style.dim('Esc close')}</Text>
      </Box>
    </Dialog>
  );
}
