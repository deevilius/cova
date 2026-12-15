import { Box, Text } from 'ink';
import { type ReactNode, useEffect, useState } from 'react';

import { pad, style } from '../../../ui/theme.js';
import { visibleWindow } from '../../components/Select.js';
import { useContentFocus, useScreenInput } from '../context.js';
import {
  type Choice,
  type Field,
  filterChoices,
  labelOf,
  listValue,
  pick,
  pickAll,
  textValue,
  validate,
  type Values,
} from './model.js';

export * from './model.js';

const LIST_ROWS = 8;

const printable = (input: string, key: { ctrl: boolean; meta: boolean }) =>
  Boolean(input) && !key.ctrl && !key.meta && [...input].every((char) => char >= ' ');

/**
 * A form: one field per line, Tab / Shift+Tab or ↑↓ to move between fields, Enter submits. Choices: ←→ move,
 * Space picks (a: all). Lists: ↑↓ move, typing filters. Values are controlled by the screen.
 */
export function Form({
  fields,
  values,
  onChange,
  onSubmit,
  submitLabel,
  disabled,
  aside,
  onEscape,
  active = true,
  stepwise = false,
}: {
  fields: Field[];
  values: Values;
  onChange: (values: Values) => void;
  onSubmit: (values: Values) => void;
  submitLabel: string;
  /** Why the form cannot be submitted right now (shown instead of the button). */
  disabled?: string;
  /** Shown to the right of the fields, e.g. a preview. */
  aside?: ReactNode;
  /** Esc goes here instead of back to the menu (e.g. a step back). */
  onEscape?: () => void;
  active?: boolean;
  /** Enter goes to the next field and submits only on the last one – for forms filled in top to bottom. */
  stepwise?: boolean;
}) {
  const focused = useContentFocus() && active;
  const [focus, setFocus] = useState(0);
  const [cursors, setCursors] = useState<Record<string, number>>({});
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const current = Math.min(focus, fields.length - 1);
  const field = fields[current];
  const labelWidth = Math.max(0, ...fields.map((candidate) => candidate.label.length));

  const shownOf = (candidate: Field): Choice[] =>
    candidate.kind === 'list' ? filterChoices(candidate.options, filters[candidate.name] ?? '') : [];

  // a list's value is the option under its cursor; keep it in step when the filter or the options change
  useEffect(() => {
    for (const candidate of fields) {
      if (candidate.kind !== 'list') {
        continue;
      }
      const shown = shownOf(candidate);
      const index = Math.min(
        cursors[candidate.name] ?? indexOf(shown, values[candidate.name]),
        shown.length - 1,
      );
      const value = shown[Math.max(0, index)]?.value;
      if (value !== undefined && value !== values[candidate.name]) {
        onChange({ ...values, [candidate.name]: value });
        return;
      }
    }
  });

  const set = (name: string, value: Values[string]) => {
    setErrors((current) => ({ ...current, [name]: '' }));
    onChange({ ...values, [name]: value });
  };
  const cursorOf = (candidate: Field) => {
    if (candidate.kind === 'list') {
      const shown = shownOf(candidate);
      return Math.min(cursors[candidate.name] ?? indexOf(shown, values[candidate.name]), shown.length - 1);
    }
    return cursors[candidate.name] ?? 0;
  };
  const setCursor = (name: string, cursor: number) =>
    setCursors((current) => ({ ...current, [name]: cursor }));
  const move = (delta: number) => setFocus((index) => (index + delta + fields.length) % fields.length);

  useScreenInput(
    (input, key) => {
      if (key.escape && onEscape && !(field?.kind === 'list' && filters[field.name])) {
        onEscape();
        return true;
      }
      if (!field) {
        if (key.return) {
          onSubmit(values);
          return true;
        }
        return false;
      }
      if (key.return && stepwise && current < fields.length - 1) {
        const problem = validate([field], values)[field.name];
        setErrors((known) => ({ ...known, [field.name]: problem ?? '' }));
        if (!problem) {
          move(1);
        }
        return true;
      }
      if (key.return) {
        const problems = validate(fields, values);
        setErrors(problems);
        const first = fields.findIndex((candidate) => problems[candidate.name]);
        if (first >= 0) {
          setFocus(first);
        } else if (!disabled) {
          onSubmit(values);
        }
        return true;
      }
      if (key.tab) {
        move(key.shift ? -1 : 1);
        return true;
      }
      if (field.kind === 'choice') {
        const cursor = cursorOf(field);
        if (key.upArrow || key.downArrow) {
          move(key.upArrow ? -1 : 1);
        } else if (key.leftArrow || key.rightArrow) {
          const next = (cursor + (key.leftArrow ? -1 : 1) + field.options.length) % field.options.length;
          setCursor(field.name, next);
          if (!field.multiple) {
            set(field.name, field.options[next]!.value);
          }
        } else if (input === ' ') {
          const option = field.options[cursor];
          if (option) {
            set(field.name, pick(field, values[field.name], option.value));
          }
        } else if (input === 'a' && field.multiple) {
          set(field.name, pickAll(field, values[field.name]));
        } else {
          return false;
        }
        return true;
      }
      if (field.kind === 'text') {
        const value = textValue(values[field.name]);
        if (key.upArrow || key.downArrow) {
          move(key.upArrow ? -1 : 1);
        } else if (key.backspace || key.delete) {
          set(field.name, [...value].slice(0, -1).join(''));
        } else if (printable(input, key)) {
          set(field.name, value + input.replace(/[\r\n]+/g, ''));
        } else {
          return false;
        }
        return true;
      }
      // list
      const shown = shownOf(field);
      const cursor = Math.max(0, cursorOf(field));
      const filter = filters[field.name] ?? '';
      if (key.upArrow || key.downArrow) {
        const next = Math.min(Math.max(0, cursor + (key.upArrow ? -1 : 1)), shown.length - 1);
        if (next === cursor) {
          move(key.upArrow ? -1 : 1);
        } else {
          setCursor(field.name, next);
          set(field.name, shown[next]!.value);
        }
      } else if (key.pageUp || key.pageDown) {
        const rows = field.rows ?? LIST_ROWS;
        const next = Math.min(Math.max(0, cursor + (key.pageUp ? -rows : rows)), shown.length - 1);
        setCursor(field.name, next);
        set(field.name, shown[next]!.value);
      } else if (key.escape && filter) {
        setFilters((current) => ({ ...current, [field.name]: '' }));
        setCursor(field.name, 0);
      } else if (key.backspace || key.delete) {
        setFilters((current) => ({ ...current, [field.name]: [...filter].slice(0, -1).join('') }));
        setCursor(field.name, 0);
      } else if (printable(input, key)) {
        setFilters((current) => ({ ...current, [field.name]: filter + input }));
        setCursor(field.name, 0);
      } else {
        return false;
      }
      return true;
    },
    { active },
  );

  const hint = field?.hint ?? (field?.kind === 'choice' ? field.options[cursorOf(field)]?.hint : undefined);

  return (
    <Box flexDirection="row" gap={2}>
      <Box flexDirection="column" flexGrow={1} flexShrink={1}>
        {fields.map((candidate, index) => (
          <FieldView
            key={candidate.name}
            field={candidate}
            value={values[candidate.name]}
            focused={focused && index === current}
            cursor={cursorOf(candidate)}
            filter={filters[candidate.name] ?? ''}
            shown={shownOf(candidate)}
            labelWidth={labelWidth}
            error={errors[candidate.name]}
          />
        ))}
        <Box marginTop={1}>
          {disabled ? (
            <Text>{style.yellow(disabled)}</Text>
          ) : (
            <Text>
              {focused ? style.accent(style.bold(`[ ${submitLabel} ]`)) : style.dim(`[ ${submitLabel} ]`)}
              {focused
                ? style.dim(stepwise && current < fields.length - 1 ? '  Enter: next field' : '  Enter')
                : ''}
            </Text>
          )}
        </Box>
        {focused && hint ? (
          <Text wrap="truncate-end">
            {style.dim(pad('', labelWidth + 2))}
            {style.dim(hint)}
          </Text>
        ) : null}
      </Box>
      {aside ? (
        <Box flexDirection="column" flexShrink={0}>
          {aside}
        </Box>
      ) : null}
    </Box>
  );
}

function indexOf(options: Choice[], value: Values[string] | undefined): number {
  return Math.max(
    0,
    options.findIndex((option) => option.value === textValue(value)),
  );
}

function FieldView({
  field,
  value,
  focused,
  cursor,
  filter,
  shown,
  labelWidth,
  error,
}: {
  field: Field;
  value: Values[string] | undefined;
  focused: boolean;
  cursor: number;
  filter: string;
  shown: Choice[];
  labelWidth: number;
  error?: string;
}) {
  const label = focused
    ? style.secondary(`❯ ${pad(field.label, labelWidth)}`)
    : `  ${pad(field.label, labelWidth)}`;
  const problem = error ? <Text>{style.yellow(`${pad('', labelWidth + 4)}▲ ${error}`)}</Text> : null;

  if (field.kind === 'choice') {
    const chosen = listValue(value);
    return (
      <Box flexDirection="column">
        <Text wrap="wrap">
          {label}
          {'  '}
          {field.options.length === 0 ? style.dim('(none)') : ''}
          {field.options
            .map((option, index) => {
              const on = chosen.includes(option.value);
              const mark = field.multiple ? (on ? style.green('◼') : '◻') : on ? style.green('●') : '○';
              const text = option.danger ? style.red(labelOf(option)) : labelOf(option);
              const shownText = focused && index === cursor ? style.underline(style.bold(text)) : text;
              return `${mark} ${shownText}`;
            })
            .join('  ')}
        </Text>
        {problem}
      </Box>
    );
  }

  if (field.kind === 'text') {
    const text = textValue(value);
    return (
      <Box flexDirection="column">
        <Text wrap="truncate-end">
          {label}
          {'  '}
          {text === '' && field.placeholder ? style.dim(field.placeholder) : text}
          {focused ? style.secondary('▏') : ''}
        </Text>
        {problem}
      </Box>
    );
  }

  const rows = field.rows ?? LIST_ROWS;
  const [start, end] = visibleWindow(shown.length, Math.max(0, cursor), rows);
  return (
    <Box flexDirection="column">
      <Text wrap="truncate-end">
        {label}
        {'  '}
        {filter ? style.bold(filter) : style.dim(focused ? 'type to filter' : '')}
        {focused ? style.accent('▌') : ''}
        {style.dim(`  ${shown.length} of ${field.options.length}`)}
      </Text>
      <Box flexDirection="column" marginLeft={labelWidth + 4}>
        {shown.length === 0 ? <Text>{style.yellow('Nothing matches.')}</Text> : null}
        {start > 0 ? <Text>{style.dim(`↑ ${start} more`)}</Text> : null}
        {shown.slice(start, end).map((option, offset) => {
          const index = start + offset;
          const active = index === Math.max(0, cursor);
          const text = option.danger ? style.red(labelOf(option)) : labelOf(option);
          return (
            <Text key={option.value} wrap="truncate-end">
              {active ? style.secondary(focused ? '❯ ' : '› ') : '  '}
              {active ? style.bold(text) : text}
              {option.hint ? style.dim(`  ${option.hint}`) : ''}
            </Text>
          );
        })}
        {end < shown.length ? <Text>{style.dim(`↓ ${shown.length - end} more`)}</Text> : null}
      </Box>
      {problem}
    </Box>
  );
}
