import { Box, Text, useInput } from 'ink';
import { useMemo, useState } from 'react';

import type { TestCase } from '../../commands/list.js';
import { style } from '../../ui/theme.js';
import { Frame, isCancelKey, type Outcome } from '../components/Frame.js';
import { useQuestionActive } from '../components/Embedded.js';
import { visibleWindow } from '../components/Select.js';
import { buildRows, filterTests, type Row, selectionState, testId, testsOf, toggle } from './model.js';

/** Rows shown at once; the list scrolls with the cursor. */
export const VISIBLE_ROWS = 14;
const TAGS_SHOWN = 8;

const plural = (count: number) => `${count} test${count === 1 ? '' : 's'}`;

function checkbox(state: 'none' | 'some' | 'all'): string {
  return state === 'all' ? style.green('◼') : state === 'some' ? style.green('◧') : '◻';
}

function RowLine({ row, active, selected }: { row: Row; active: boolean; selected: ReadonlySet<string> }) {
  const pointer = active ? style.secondary('❯ ') : '  ';
  const state = selectionState(selected, testsOf(row));
  if (row.kind === 'file') {
    return (
      <Text wrap="truncate-end">
        {pointer}
        {checkbox(state)} {active ? style.bold(row.file) : style.secondary(row.file)}{' '}
        {style.dim(`(${row.tests.length})`)}
      </Text>
    );
  }
  const title = row.test.title.split(' › ').slice(-1)[0];
  return (
    <Text wrap="truncate-end">
      {pointer}
      {'  '}
      {checkbox(state)} {active ? style.bold(title ?? '') : title} {style.dim(`:${row.test.line}`)}
      {row.test.tags.length > 0 ? ` ${style.accent(row.test.tags.join(' '))}` : ''}
    </Text>
  );
}

/**
 * Browses the tests of a project: type to filter by title, file or tag (`@smoke`), Space selects a test or a whole
 * file, Tab all shown tests, Enter runs the selection (or the test under the cursor when nothing is selected).
 */
export function TestBrowser({
  message,
  tests,
  tags,
  visibleRows = VISIBLE_ROWS,
  onDone,
}: {
  message: string;
  tests: TestCase[];
  /** Tags with the number of tests carrying them, shown as a hint for the filter. */
  tags: Array<[string, number]>;
  /** Rows of tests shown at once. */
  visibleRows?: number;
  onDone: (result: { value: TestCase[] } | undefined) => void;
}) {
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const [selected, setSelected] = useState<ReadonlySet<string>>(new Set());
  const [outcome, setOutcome] = useState<Outcome>({ state: 'open' });
  const active = useQuestionActive(outcome.state === 'open');

  const shown = useMemo(() => filterTests(tests, query), [tests, query]);
  const rows = useMemo(() => buildRows(shown), [shown]);
  const current = Math.min(cursor, Math.max(0, rows.length - 1));

  const changeQuery = (next: string) => {
    setQuery(next);
    setCursor(0);
  };

  useInput(
    (input, key) => {
      if (key.escape && query) {
        changeQuery('');
      } else if (isCancelKey(input, key)) {
        onDone(undefined);
        setOutcome({ state: 'cancelled' });
      } else if (key.upArrow) {
        setCursor(Math.max(0, current - 1));
      } else if (key.downArrow) {
        setCursor(Math.min(rows.length - 1, current + 1));
      } else if (key.pageUp) {
        setCursor(Math.max(0, current - visibleRows));
      } else if (key.pageDown) {
        setCursor(Math.min(rows.length - 1, current + visibleRows));
      } else if (input === ' ') {
        const row = rows[current];
        if (row) {
          setSelected(toggle(selected, testsOf(row)));
        }
      } else if (key.tab) {
        setSelected(toggle(selected, shown));
      } else if (key.return) {
        const row = rows[current];
        const chosen =
          selected.size > 0 ? tests.filter((test) => selected.has(testId(test))) : row ? testsOf(row) : [];
        if (chosen.length > 0) {
          onDone({ value: chosen });
          setOutcome({ state: 'answered', summary: plural(chosen.length) });
        }
      } else if (key.backspace || key.delete) {
        changeQuery(query.slice(0, -1));
      } else if (input && !key.ctrl && !key.meta && [...input].every((char) => char >= ' ')) {
        changeQuery(query + input);
      }
    },
    { isActive: active },
  );

  const [start, end] = visibleWindow(rows.length, current, visibleRows);
  const hint = [
    'type to filter',
    '↑↓ move',
    'Space select',
    'Tab all shown',
    selected.size > 0 ? `Enter run ${plural(selected.size)}` : 'Enter run',
    query ? 'Esc clear' : 'Esc back',
  ].join(' · ');

  return (
    <Frame message={message} outcome={outcome} hint={hint}>
      <Text>
        {style.dim('Filter ')}
        {query ? style.bold(query) : style.dim('title, file or @tag – comma for more')}
        {style.accent('▌')}
        {'  '}
        {style.dim(`${plural(shown.length)} of ${tests.length}`)}
        {selected.size > 0 ? style.green(`  ${selected.size} selected`) : ''}
      </Text>
      {tags.length > 0 ? (
        <Text wrap="truncate-end">
          {style.dim(
            `Tags   ${tags
              .slice(0, TAGS_SHOWN)
              .map(([tag, count]) => `${tag} ${count}`)
              .join('  ')}`,
          )}
        </Text>
      ) : null}
      <Box flexDirection="column" marginTop={1}>
        {rows.length === 0 ? <Text>{style.yellow('No test matches the filter.')}</Text> : null}
        {start > 0 ? <Text>{style.dim(`  ↑ ${start} more`)}</Text> : null}
        {rows.slice(start, end).map((row, offset) => (
          <RowLine
            key={row.kind === 'file' ? `file:${row.file}` : testId(row.test)}
            row={row}
            active={start + offset === current}
            selected={selected}
          />
        ))}
        {end < rows.length ? <Text>{style.dim(`  ↓ ${rows.length - end} more`)}</Text> : null}
      </Box>
    </Frame>
  );
}
