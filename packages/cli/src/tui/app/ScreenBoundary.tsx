import { Box, Text, useInput } from 'ink';
import { Component, type ReactNode } from 'react';

import { style } from '../../ui/theme.js';
import { useQuestionActive } from '../components/Embedded.js';

interface Props {
  /** Another screen (or run) starts afresh. */
  screen: string;
  children: ReactNode;
  onError(error: Error): void;
  onBack(): void;
}

/** Keeps cova running when a screen fails: the error takes the place of the screen, the menu still works. */
export class ScreenBoundary extends Component<Props, { error?: Error; screen: string }> {
  override state: { error?: Error; screen: string } = { screen: this.props.screen };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  static getDerivedStateFromProps(props: Props, state: { error?: Error; screen: string }) {
    return props.screen === state.screen ? null : { error: undefined, screen: props.screen };
  }

  override componentDidCatch(error: Error) {
    this.props.onError(error);
  }

  override render() {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }
    return <Failed error={error} onBack={this.props.onBack} />;
  }
}

function Failed({ error, onBack }: { error: Error; onBack(): void }) {
  useInput((_input, key) => key.escape && onBack(), { isActive: useQuestionActive(true) });
  return (
    <Box flexDirection="column">
      <Text>{style.red(`${style.bold('This screen failed:')} ${error.message}`)}</Text>
      <Text>{style.dim('Esc back to the menu · m Messages has the details')}</Text>
    </Box>
  );
}
