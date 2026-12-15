import { Box, Text } from 'ink';
import { useState } from 'react';

import { style } from '../../../ui/theme.js';
import { useApi, useAppState, useContentSize, useHints, useScreenInput } from '../context.js';
import { Title } from './common.js';

/** Everything cova printed while the app had the screen (warnings, created files, stack traces). */
export function Log() {
  const { store } = useApi();
  const log = useAppState((state) => state.log);
  const { height } = useContentSize();
  const rows = Math.max(3, height - 3);
  // 0 = following the end; otherwise lines scrolled up
  const [offset, setOffset] = useState(0);
  const maxOffset = Math.max(0, log.length - rows);
  const scrolled = Math.min(offset, maxOffset);
  useHints('↑↓ PgUp PgDn scroll · c clear');

  useScreenInput((input, key) => {
    if (key.upArrow) {
      setOffset(Math.min(maxOffset, scrolled + 1));
    } else if (key.downArrow) {
      setOffset(Math.max(0, scrolled - 1));
    } else if (key.pageUp) {
      setOffset(Math.min(maxOffset, scrolled + rows));
    } else if (key.pageDown) {
      setOffset(Math.max(0, scrolled - rows));
    } else if (input === 'c') {
      store.set((state) => ({ ...state, log: [] }));
      setOffset(0);
    } else {
      return false;
    }
    return true;
  });

  const end = log.length - scrolled;
  const shown = log.slice(Math.max(0, end - rows), end);
  return (
    <Box flexDirection="column">
      <Title title="Messages" subtitle={`${log.length} lines${scrolled > 0 ? ` · ${scrolled} below` : ''}`} />
      {log.length === 0 ? <Text>{style.dim('Nothing printed yet.')}</Text> : null}
      {shown.map((line, index) => (
        <Text key={index} wrap="truncate-end">
          {line}
        </Text>
      ))}
    </Box>
  );
}
