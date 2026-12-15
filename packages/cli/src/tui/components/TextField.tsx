import { Text, useInput } from 'ink';
import { useState } from 'react';

import { style } from '../../ui/theme.js';
import { Frame, isCancelKey, type Outcome } from './Frame.js';
import { useQuestionActive } from './Embedded.js';

/** Returns an error message, or nothing when the value is fine. */
export type Validate = (value: string | undefined) => string | Error | undefined;

/**
 * A line of text. Enter submits – an empty line takes `defaultValue`; `validate` can refuse the value with a
 * message. Esc cancels.
 */
export function TextField({
  message,
  placeholder,
  defaultValue,
  initialValue = '',
  validate,
  onDone,
}: {
  message: string;
  placeholder?: string;
  defaultValue?: string;
  initialValue?: string;
  validate?: Validate;
  onDone: (result: { value: string } | undefined) => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome>({ state: 'open' });
  const active = useQuestionActive(outcome.state === 'open');

  useInput(
    (input, key) => {
      if (isCancelKey(input, key)) {
        onDone(undefined);
        setOutcome({ state: 'cancelled' });
        return;
      }
      if (key.return) {
        const submitted = value === '' && defaultValue !== undefined ? defaultValue : value;
        const problem = validate?.(submitted);
        if (problem) {
          setError(problem instanceof Error ? problem.message : problem);
          return;
        }
        onDone({ value: submitted });
        setOutcome({ state: 'answered', summary: submitted === '' ? style.dim('(empty)') : submitted });
        return;
      }
      setError(undefined);
      if (key.backspace || key.delete) {
        setValue((current) => [...current].slice(0, -1).join(''));
      } else if (input && !key.ctrl && !key.meta && !key.tab && !key.upArrow && !key.downArrow) {
        // pasted text arrives as one input; line breaks are never part of a single-line answer
        setValue((current) => current + input.replace(/[\r\n]+/g, ''));
      }
    },
    { isActive: active },
  );

  return (
    <Frame message={message} outcome={outcome} error={error} hint="Enter confirm · Esc back">
      <Text>
        {style.secondary('❯ ')}
        {value === '' && placeholder ? style.dim(placeholder) : value}
        {style.secondary('▏')}
      </Text>
    </Frame>
  );
}
