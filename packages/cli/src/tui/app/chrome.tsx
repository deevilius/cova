import { Box, Text } from 'ink';
import { Fragment, useEffect, useState } from 'react';

import { pad, style, voice } from '../../ui/theme.js';
import { entriesOf, type MenuAction, type MenuSection } from '../menu/model.js';
import { useAppState } from './context.js';
import type { Route } from './model.js';

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/** Width of the menu column (without its border). */
export const SIDEBAR_WIDTH = 26;

/** The screen a menu action opens. */
export const screenOf: Partial<Record<MenuAction, Route['id']>> = {
  run: 'run',
  browse: 'browse',
  report: 'results',
  debug: 'debug',
  ui: 'ui',
  record: 'record',
  list: 'tree',
  doctor: 'doctor',
  new: 'new',
  agent: 'agent',
  docs: 'docs',
  log: 'log',
};

/** Top bar: name, project and stage of the session (P / S change them), version. */
export function Header({ version, width }: { version: string; width: number }) {
  const scope = useAppState((state) => state.scope);
  const left = `${style.bold(style.accent(' COVA '))} ${style.dim(voice.title.toLowerCase())}`;
  const right = [
    `${style.accent('P')} ${scope.project ? style.bold(scope.project) : style.dim('all projects')}`,
    `${style.accent('S')} ${scope.stage ? style.bold(scope.stage) : style.dim('default stage')}`,
    style.dim(`v${version} `),
  ].join(style.dim('  │  '));
  return (
    <Box width={width} justifyContent="space-between">
      <Text wrap="truncate-end">{left}</Text>
      <Text wrap="truncate-end">{right}</Text>
    </Box>
  );
}

/** The menu: always visible; highlights the entry under the cursor (menu focus) and the open screen. */
export function Sidebar({ sections, height }: { sections: MenuSection[]; height: number }) {
  const { focus, menuCursor, route, busy, lastRun } = useAppState((state) => state);
  const entries = entriesOf(sections);
  const cursorEntry = entries[menuCursor];
  const width = SIDEBAR_WIDTH - 2;
  const labelWidth = width - 4;
  return (
    <Box flexDirection="column" width={SIDEBAR_WIDTH} height={height} paddingX={1} flexShrink={0}>
      {sections.map((section, sectionIndex) => (
        <Fragment key={sectionIndex}>
          {section.title ? (
            <Box marginTop={sectionIndex === 0 ? 0 : 1}>
              <Text>{style.dim(section.title.toUpperCase())}</Text>
            </Box>
          ) : (
            <Box marginTop={1}>
              <Text>{style.dim('─'.repeat(width))}</Text>
            </Box>
          )}
          {section.entries.map((entry) => {
            const isCursor = focus === 'menu' && entry === cursorEntry;
            const isOpen = screenOf[entry.action] === route.id;
            const label = pad(entry.label, labelWidth).slice(0, labelWidth + 8);
            const text = busy
              ? style.dim(`  ${entry.key} ${label}`)
              : `${isCursor ? style.secondary('❯') : isOpen ? style.accent('▌') : ' '} ${style.accent(entry.key)} ${
                  isCursor ? style.bold(style.secondary(label)) : isOpen ? style.bold(label) : label
                }`;
            return (
              <Text key={entry.action} wrap="truncate-end">
                {text}
              </Text>
            );
          })}
        </Fragment>
      ))}
      <Box flexGrow={1} />
      {lastRun ? (
        <Box flexDirection="column">
          <Text>{style.dim('LAST RUN')}</Text>
          <Text wrap="truncate-end">{lastRun}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

const MENU_HINTS =
  '↑↓ move · Enter or key open · Tab screen · P project · S stage · : palette · ? help · q quit';
const CONTENT_HINTS = 'Esc menu · Ctrl+P palette';

/** Bottom bar: key hints of what has the focus (or a message), and whether a task runs. */
export function StatusBar({ width }: { width: number }) {
  const { focus, hints, toast, busy, overlay } = useAppState((state) => state);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!busy) {
      return;
    }
    const timer = setInterval(() => setFrame((current) => (current + 1) % SPINNER.length), 100);
    return () => clearInterval(timer);
  }, [busy]);

  const tone = { info: style.secondary, success: style.green, warn: style.yellow, error: style.red };
  const left = toast
    ? tone[toast.tone](toast.text)
    : overlay
      ? style.dim('Esc close')
      : focus === 'menu'
        ? style.dim(MENU_HINTS)
        : style.dim([hints, busy ? 'Ctrl+C stop' : CONTENT_HINTS].filter(Boolean).join(' · '));
  const right = busy ? `${style.accent(SPINNER[frame]!)} ${busy}` : style.dim('● idle');
  return (
    <Box width={width} justifyContent="space-between">
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{` ${left}`}</Text>
      </Box>
      <Box flexShrink={0} marginLeft={2}>
        <Text>{`${right} `}</Text>
      </Box>
    </Box>
  );
}
