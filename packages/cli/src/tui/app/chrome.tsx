import { Box, Text } from 'ink';
import { Fragment, type ReactNode, useEffect, useState } from 'react';

import { colors, inkColor, pad, sectionIcons, style, visibleWidth, voice } from '../../ui/theme.js';
import { entriesOf, type MenuAction, type MenuSection } from '../menu/model.js';
import { useAppState } from './context.js';
import * as model from './model.js';
import type { Route } from './model.js';

const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/** Width of the menu column (inside its frame); narrow windows get the narrow menu. */
export const SIDEBAR_WIDTH = 26;
export const NARROW_SIDEBAR_WIDTH = 16;
/** Below this many columns the menu gets narrow. */
export const NARROW_COLUMNS = 100;

export const sidebarWidth = (columns: number): number =>
  columns < NARROW_COLUMNS ? NARROW_SIDEBAR_WIDTH : SIDEBAR_WIDTH;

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

/** Cuts text to `width` visible characters (plain text only). */
const cut = (text: string, width: number) =>
  visibleWidth(text) > width ? `${[...text].slice(0, Math.max(0, width - 1)).join('')}…` : text;

/**
 * Top bar: name, project and stage of the session (P / S change them), version. When the session reaches a
 * production stage it turns into a red warning band. On the start screen (`session` false) only name and version.
 */
export function Header({
  version,
  width,
  session = true,
}: {
  version: string;
  width: number;
  session?: boolean;
}) {
  const scope = useAppState((state) => state.scope);
  const production = useAppState((state) => state.production) ?? [];
  const project = scope.project ?? 'no project';
  const stage = scope.stage ?? 'no stage';
  if (!session) {
    return (
      <Box width={width} justifyContent="space-between">
        <Text wrap="truncate-end">{`${style.onAccent(' COVA ')} ${style.dim(voice.title.toLowerCase())}`}</Text>
        <Text>{style.dim(`v${version} `)}</Text>
      </Box>
    );
  }
  if (production.length > 0) {
    const left = ` COVA  ▲ PRODUCTION: ${production.join(', ')} – tests run against real systems`;
    const right = `P ${project}  │  S ${stage}  │  v${version} `;
    const gap = Math.max(1, width - visibleWidth(left) - visibleWidth(right));
    return (
      <Box width={width}>
        <Text wrap="truncate-end">{style.onRed(cut(left + ' '.repeat(gap) + right, width))}</Text>
      </Box>
    );
  }
  const left = `${style.onAccent(' COVA ')} ${style.dim(voice.title.toLowerCase())}`;
  const right = [
    `${style.onSecondary(' P ')} ${style.bold(project)}`,
    `${style.onSecondary(' S ')} ${scope.stage ? style.bold(stage) : style.dim(stage)}`,
    style.dim(`v${version} `),
  ].join('  ');
  return (
    <Box width={width} justifyContent="space-between">
      <Text wrap="truncate-end">{left}</Text>
      <Text wrap="truncate-end">{right}</Text>
    </Box>
  );
}

/**
 * A frame with its title in the top line (`╭─ Run tests · subtitle ───╮`); the frame of what has the focus is
 * coloured, the others are grey.
 */
export function FramePanel({
  title,
  subtitle,
  focused,
  width,
  height,
  paddingX = 0,
  children,
}: {
  title: string;
  subtitle?: string;
  focused: boolean;
  width: number;
  height: number;
  paddingX?: number;
  children: ReactNode;
}) {
  const line = focused ? style.secondary : colors.gray;
  const room = width - 5; // ╭─ … ─╮
  const titleText = cut(title, room);
  const subtitleText = subtitle ? cut(` · ${subtitle}`, room - visibleWidth(titleText)) : '';
  const rest = Math.max(1, width - 4 - visibleWidth(titleText) - visibleWidth(subtitleText));
  const top =
    line('╭─ ') +
    (focused ? style.bold(style.accent(titleText)) : style.bold(titleText)) +
    style.dim(subtitleText) +
    line(` ${'─'.repeat(Math.max(0, rest - 1))}╮`);
  return (
    <Box flexDirection="column" width={width} height={height} flexShrink={0}>
      <Text wrap="truncate-end">{top}</Text>
      <Box
        flexDirection="column"
        borderStyle="round"
        borderTop={false}
        borderColor={inkColor(focused ? 'focus' : 'frame')}
        paddingX={paddingX}
        width={width}
        height={height - 1}
        overflow="hidden"
      >
        {children}
      </Box>
    </Box>
  );
}

/** The menu: always visible; a bar marks the entry under the cursor (menu focus), a stripe the open screen. */
export function Sidebar({
  sections,
  height,
  width,
}: {
  sections: MenuSection[];
  height: number;
  width: number;
}) {
  const { focus, menuCursor, route, busy, lastRun } = useAppState((state) => state);
  const openAgent = useAppState(model.openAgentOf);
  const entries = entriesOf(sections);
  const cursorEntry = entries[menuCursor];
  const inner = width - 2;
  const narrow = width < SIDEBAR_WIDTH;
  // when the window is low: first the blank lines between the sections go, then the last run – the titles stay
  const rows = sections.length + entries.length;
  const gaps = sections.length - 1;
  const lastRunRows = lastRun ? 2 : 0;
  const spaced = rows + gaps + lastRunRows <= height;
  const showLastRun = lastRun && rows + lastRunRows <= height;
  return (
    <Box flexDirection="column" width={width} height={height} paddingX={1} flexShrink={0} overflow="hidden">
      {sections.map((section, sectionIndex) => (
        <Fragment key={sectionIndex}>
          {section.title ? (
            <Box marginTop={spaced && sectionIndex > 0 ? 1 : 0} flexShrink={0}>
              <Text wrap="truncate-end">
                {style.accent(sectionIcons[section.title] ?? '·')}{' '}
                {style.dim((narrow ? (section.short ?? section.title) : section.title).toUpperCase())}
              </Text>
            </Box>
          ) : (
            <Box marginTop={spaced ? 1 : 0} flexShrink={0}>
              <Text>{style.dim('─'.repeat(inner))}</Text>
            </Box>
          )}
          {section.entries.map((entry) => {
            const isCursor = focus === 'menu' && entry === cursorEntry;
            const isOpen = entry.agent ? entry.agent === openAgent : screenOf[entry.action] === route.id;
            const label = cut(entry.label, inner - 4);
            if (entry.soon) {
              // announced, not there yet: greyed out, no key, "soon" when it fits
              const tag = visibleWidth(label) + 9 <= inner ? ` ${SOON}` : '';
              const text = isCursor
                ? style.onSecondary(pad(`    ${label}${tag}`, inner))
                : style.dim(`    ${label}${tag}`);
              return (
                <Box key={entry.label} flexShrink={0}>
                  <Text wrap="truncate-end">{text}</Text>
                </Box>
              );
            }
            const text = busy
              ? style.dim(`  ${entry.key} ${label}`)
              : isCursor
                ? style.onSecondary(pad(` ${entry.key} ${label}`, inner))
                : `${isOpen ? style.accent('▌') : ' '} ${style.accent(entry.key)} ${isOpen ? style.bold(label) : label}`;
            return (
              <Box key={entry.agent ?? entry.action} flexShrink={0}>
                <Text wrap="truncate-end">{text}</Text>
              </Box>
            );
          })}
        </Fragment>
      ))}
      <Box flexGrow={1} />
      {showLastRun ? (
        <Box flexDirection="column" flexShrink={0}>
          <Text>{style.dim('LAST RUN')}</Text>
          <Text wrap="truncate-end">{lastRun}</Text>
        </Box>
      ) : null}
    </Box>
  );
}

/** Tag of menu entries that are announced but not there yet. */
const SOON = 'soon';

const MENU_HINTS =
  '↑↓ move · Enter or key open · Tab screen · P project · S stage · : palette · ? help · q quit';
const CONTENT_HINTS = 'Esc menu · Ctrl+P palette';

/**
 * Bottom bar: where the keys go (a block), their hints or a message, and whether a task runs; `text` replaces the
 * hints (start screen).
 */
export function StatusBar({ width, text }: { width: number; text?: string }) {
  const { focus, hints, toast, busy, overlay } = useAppState((state) => state);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    if (!busy) {
      return;
    }
    const timer = setInterval(() => setFrame((current) => (current + 1) % SPINNER.length), 100);
    return () => clearInterval(timer);
  }, [busy]);

  const mode = text
    ? style.onAccent(' START ')
    : overlay
      ? style.onAccent(' DIALOG ')
      : focus === 'menu'
        ? style.onSecondary(' MENU ')
        : style.onSecondary(' SCREEN ');
  const tone = {
    info: [style.onSecondary, style.secondary],
    success: [style.onGreen, style.green],
    warn: [style.onAccent, style.yellow],
    error: [style.onRed, style.red],
  } as const;
  const message = toast
    ? `${tone[toast.tone][0](toast.tone === 'error' ? ' ✘ ' : toast.tone === 'success' ? ' ✔ ' : ' ! ')} ${tone[toast.tone][1](toast.text)}`
    : text
      ? style.dim(text)
      : overlay
        ? style.dim('Esc close')
        : focus === 'menu'
          ? style.dim(MENU_HINTS)
          : style.dim([hints, busy ? 'Ctrl+C stop' : CONTENT_HINTS].filter(Boolean).join(' · '));
  const right = busy ? style.onAccent(` ${SPINNER[frame]!} ${busy} `) : style.onGray(' ● idle ');
  return (
    <Box width={width} justifyContent="space-between">
      <Box flexShrink={1}>
        <Text wrap="truncate-end">{`${mode} ${message}`}</Text>
      </Box>
      <Box flexShrink={0} marginLeft={2}>
        <Text>{right}</Text>
      </Box>
    </Box>
  );
}
