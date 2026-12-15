import { Text, useInput } from 'ink';
import { type ReactNode, useState } from 'react';

import { style } from '../../ui/theme.js';
import { Frame, isCancelKey, type Outcome } from './Frame.js';
import { useQuestionActive } from './Embedded.js';

export interface Option<T> {
  value: T;
  label?: string;
  hint?: string;
}

/** Lines of options shown at once; longer lists scroll with the cursor. */
export const VISIBLE_OPTIONS = 10;

export const labelOf = <T,>(option: Option<T>) => option.label ?? String(option.value);

/** The window of options around the cursor, so long lists scroll instead of running off the screen. */
export function visibleWindow(length: number, cursor: number, size = VISIBLE_OPTIONS): [number, number] {
  if (length <= size) {
    return [0, length];
  }
  const start = Math.min(Math.max(0, cursor - Math.floor(size / 2)), length - size);
  return [start, start + size];
}

function OptionLine<T>({ option, active, mark }: { option: Option<T>; active: boolean; mark: string }) {
  const label = labelOf(option);
  return (
    <Text>
      {active ? style.secondary(`❯ ${mark} ${label}`) : `  ${mark} ${label}`}
      {option.hint ? style.dim(`  ${option.hint}`) : ''}
    </Text>
  );
}

function Scrolled<T>({
  options,
  cursor,
  render,
}: {
  options: Option<T>[];
  cursor: number;
  render: (option: Option<T>, index: number) => ReactNode;
}) {
  const [start, end] = visibleWindow(options.length, cursor);
  return (
    <>
      {start > 0 ? <Text>{style.dim(`  ↑ ${start} more`)}</Text> : null}
      {options.slice(start, end).map((option, offset) => render(option, start + offset))}
      {end < options.length ? <Text>{style.dim(`  ↓ ${options.length - end} more`)}</Text> : null}
    </>
  );
}

/** One choice from a list: ↑/↓ (or k/j) to move, Enter to choose, Esc to cancel. */
export function Select<T>({
  message,
  options,
  initialValue,
  onDone,
}: {
  message: string;
  options: Option<T>[];
  initialValue?: T;
  onDone: (result: { value: T } | undefined) => void;
}) {
  const initial = Math.max(
    0,
    options.findIndex((option) => option.value === initialValue),
  );
  const [cursor, setCursor] = useState(initial);
  const [outcome, setOutcome] = useState<Outcome>({ state: 'open' });
  const active = useQuestionActive(outcome.state === 'open');

  useInput(
    (input, key) => {
      if (isCancelKey(input, key)) {
        onDone(undefined);
        setOutcome({ state: 'cancelled' });
      } else if (key.upArrow || input === 'k') {
        setCursor((index) => (index - 1 + options.length) % options.length);
      } else if (key.downArrow || input === 'j') {
        setCursor((index) => (index + 1) % options.length);
      } else if (key.return) {
        const chosen = options[cursor]!;
        onDone({ value: chosen.value });
        setOutcome({ state: 'answered', summary: labelOf(chosen) });
      }
    },
    { isActive: active },
  );

  return (
    <Frame message={message} outcome={outcome} hint="↑↓ move · Enter choose · Esc back">
      <Scrolled
        options={options}
        cursor={cursor}
        render={(option, index) => (
          <OptionLine
            key={index}
            option={option}
            active={index === cursor}
            mark={index === cursor ? '●' : '○'}
          />
        )}
      />
    </Frame>
  );
}

/** Several choices: Space toggles, a toggles all, Enter confirms, Esc cancels. */
export function MultiSelect<T>({
  message,
  options,
  initialValues = [],
  required = false,
  onDone,
}: {
  message: string;
  options: Option<T>[];
  initialValues?: T[];
  required?: boolean;
  onDone: (result: { value: T[] } | undefined) => void;
}) {
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(
    () => new Set(options.flatMap((option, index) => (initialValues.includes(option.value) ? [index] : []))),
  );
  const [error, setError] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome>({ state: 'open' });
  const active = useQuestionActive(outcome.state === 'open');

  useInput(
    (input, key) => {
      setError(undefined);
      if (isCancelKey(input, key)) {
        onDone(undefined);
        setOutcome({ state: 'cancelled' });
      } else if (key.upArrow || input === 'k') {
        setCursor((index) => (index - 1 + options.length) % options.length);
      } else if (key.downArrow || input === 'j') {
        setCursor((index) => (index + 1) % options.length);
      } else if (input === ' ') {
        setSelected((current) => {
          const next = new Set(current);
          if (next.has(cursor)) {
            next.delete(cursor);
          } else {
            next.add(cursor);
          }
          return next;
        });
      } else if (input === 'a') {
        setSelected((current) =>
          current.size === options.length ? new Set() : new Set(options.map((_, index) => index)),
        );
      } else if (key.return) {
        if (required && selected.size === 0) {
          setError('Choose at least one (Space)');
          return;
        }
        const chosen = options.filter((_, index) => selected.has(index));
        onDone({ value: chosen.map((option) => option.value) });
        setOutcome({ state: 'answered', summary: chosen.map(labelOf).join(', ') || 'none' });
      }
    },
    { isActive: active },
  );

  return (
    <Frame
      message={message}
      outcome={outcome}
      error={error}
      hint="↑↓ move · Space select · a all · Enter confirm · Esc back"
    >
      <Scrolled
        options={options}
        cursor={cursor}
        render={(option, index) => (
          <OptionLine
            key={index}
            option={option}
            active={index === cursor}
            mark={selected.has(index) ? style.green('◼') : '◻'}
          />
        )}
      />
    </Frame>
  );
}
