import { Text, useInput } from 'ink';
import { useState } from 'react';

import { style } from '../../ui/theme.js';
import { Frame, isCancelKey, type Outcome } from './Frame.js';
import { useQuestionActive } from './Embedded.js';

/** Yes or no: ←/→ or y/n to choose, Enter to confirm, Esc to cancel. */
export function Confirm({
  message,
  initialValue = true,
  onDone,
}: {
  message: string;
  initialValue?: boolean;
  onDone: (result: { value: boolean } | undefined) => void;
}) {
  const [yes, setYes] = useState(initialValue);
  const [outcome, setOutcome] = useState<Outcome>({ state: 'open' });
  const active = useQuestionActive(outcome.state === 'open');

  const answer = (value: boolean) => {
    onDone({ value });
    setOutcome({ state: 'answered', summary: value ? 'Yes' : 'No' });
  };

  useInput(
    (input, key) => {
      if (isCancelKey(input, key)) {
        onDone(undefined);
        setOutcome({ state: 'cancelled' });
      } else if (key.leftArrow || key.rightArrow || key.tab) {
        setYes((current) => !current);
      } else if (input.toLowerCase() === 'y' || input.toLowerCase() === 'j') {
        answer(true);
      } else if (input.toLowerCase() === 'n') {
        answer(false);
      } else if (key.return) {
        answer(yes);
      }
    },
    { isActive: active },
  );

  const choice = (label: string, active: boolean) =>
    active ? style.secondary(`● ${label}`) : style.dim(`○ ${label}`);

  return (
    <Frame message={message} outcome={outcome} hint="←→ or y/n · Enter confirm · Esc back">
      <Text>
        {choice('Yes', yes)} {style.dim('/')} {choice('No', !yes)}
      </Text>
    </Frame>
  );
}
