import { Box, Text, useApp } from 'ink';
import { type ReactNode, useEffect } from 'react';

import { style } from '../../ui/theme.js';
import { useEmbedded } from './Embedded.js';

/** How a question ended: still open, answered (with the answer shown in the scrollback) or cancelled. */
export type Outcome = { state: 'open' } | { state: 'answered'; summary: string } | { state: 'cancelled' };

/** Symbols in the left column of a question, like a timeline: open, answered, cancelled. */
export const marks = { open: '◆', answered: '◇', cancelled: '■', error: '▲' } as const;

/**
 * The frame of every question: the open state shows the message, the body and a key hint; once it ends, a single
 * line remains in the scrollback (`◇ message · answer`) and Ink is told to exit.
 */
export function Frame({
  message,
  outcome,
  hint,
  error,
  children,
}: {
  message: string;
  outcome: Outcome;
  hint: string;
  error?: string;
  children: ReactNode;
}) {
  const { exit } = useApp();
  const embedded = useEmbedded();
  useEffect(() => {
    if (outcome.state !== 'open' && !embedded) {
      exit();
    }
  }, [outcome, exit, embedded]);

  if (outcome.state === 'answered' && !embedded) {
    return (
      <Text>
        {style.dim(marks.answered)} {message} {style.dim(`· ${outcome.summary}`)}
      </Text>
    );
  }
  if (outcome.state === 'cancelled' && !embedded) {
    return (
      <Text>
        {style.red(marks.cancelled)} {message} {style.dim('· cancelled')}
      </Text>
    );
  }
  return (
    <Box flexDirection="column">
      <Text>
        {style.accent(marks.open)} {style.bold(message)}
      </Text>
      <Box flexDirection="column" marginLeft={2}>
        {children}
      </Box>
      {error ? (
        <Text>
          {'  '}
          {style.yellow(`${marks.error} ${error}`)}
        </Text>
      ) : null}
      <Text>
        {'  '}
        {style.dim(hint)}
      </Text>
    </Box>
  );
}

/** Ctrl+C or Esc – both cancel a question (the menu then goes back to its start). */
export function isCancelKey(input: string, key: { escape: boolean; ctrl: boolean }): boolean {
  return key.escape || (key.ctrl && input === 'c');
}
