import { Box, Text } from 'ink';
import Gradient from 'ink-gradient';

import { colorful, lightTheme, LOGO, LOGO_WIDTH, pad, style, voice } from '../../ui/theme.js';

/** Gradient of the logo: from the brand colour to the second colour of the theme. */
const GRADIENT = lightTheme ? ['#af00af', '#005faf'] : ['#ffd75f', '#5fd7ff'];

/** Columns the logo with its text needs. */
export const LOGO_COLUMNS = LOGO_WIDTH + 3 + voice.title.length;

/**
 * The big COVA letters in a colour gradient, the name and the version beside them – for the start screen and home
 * of the app. Without colours the letters stay plain.
 */
export function Logo({ version }: { version: string }) {
  const letters = LOGO.map((line) => pad(line, LOGO_WIDTH)).join('\n');
  return (
    <Box flexDirection="row" gap={3}>
      {colorful ? (
        <Gradient colors={GRADIENT}>
          <Text>{letters}</Text>
        </Gradient>
      ) : (
        <Text>{letters}</Text>
      )}
      <Box flexDirection="column" justifyContent="center">
        <Text>{style.accent(style.bold(voice.title))}</Text>
        <Text>{style.dim('Serenity/JS + Playwright Test')}</Text>
        <Text>{style.dim(`v${version}`)}</Text>
      </Box>
    </Box>
  );
}
