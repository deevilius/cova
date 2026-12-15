import { Box, Text } from 'ink';

import { banner, style, voice } from '../../../ui/theme.js';
import { useApi, useAppState, useContentSize } from '../context.js';

const START: Array<[string, string]> = [
  ['r', 'Run tests – choose projects, stages, browsers and tags, see what will run'],
  ['o', 'Results – failures of the last runs, traces, reports'],
  ['t', 'Projects & tests – everything there is, as a tree'],
  ['k', 'Check setup – when something does not work, start here'],
  ['h', 'Docs – "Quick start" gets you to a first green test'],
];

/** The start screen: logo, the last run and where to begin. */
export function Home() {
  const { version } = useApi();
  const { height } = useContentSize();
  const lastRun = useAppState((state) => state.lastRun);
  const logo = banner(version).split('\n').filter(Boolean);
  return (
    <Box flexDirection="column">
      {height >= 22 ? logo.map((line, index) => <Text key={index}>{line}</Text>) : null}
      <Box marginTop={1} flexDirection="column">
        <Text>{style.bold(voice.greeting)}</Text>
        {lastRun ? (
          <Text wrap="truncate-end">
            {style.dim('Last run  ')}
            {lastRun}
          </Text>
        ) : (
          <Text>{style.dim('No runs yet – press r to run tests.')}</Text>
        )}
      </Box>
      <Box marginTop={1} flexDirection="column">
        {START.map(([key, text]) => (
          <Text key={key} wrap="truncate-end">
            {style.accent(key)} {text}
          </Text>
        ))}
      </Box>
      <Box marginTop={1} flexDirection="column">
        <Text wrap="truncate-end">
          {style.dim('Press the letter of a menu entry, or move with ↑↓ and Enter. ')}
          {style.accent('P')}
          {style.dim(' / ')}
          {style.accent('S')}
          {style.dim(' choose project and stage for all screens, ')}
          {style.accent(':')}
          {style.dim(' finds anything, ')}
          {style.accent('?')}
          {style.dim(' shows all keys.')}
        </Text>
      </Box>
    </Box>
  );
}
