import { Box, Text, useInput } from 'ink';
import { useMemo, useState } from 'react';

import { formatDuration, style, symbols } from '../../ui/theme.js';
import { Frame, isCancelKey, type Outcome } from '../components/Frame.js';
import { useQuestionActive } from '../components/Embedded.js';
import { visibleWindow } from '../components/Select.js';
import { actionsFor, ago, buildRows, type ResultAction, type ResultRow, type RunRecord } from './model.js';

export const VISIBLE_ROWS = 14;

function counts(run: RunRecord): string {
  const { passed, failed, flaky, skipped, duration } = run.summary;
  const total = passed + failed + flaky + skipped;
  return [
    style.green(`${symbols.ok} ${passed}`),
    failed > 0 ? style.red(`${symbols.fail} ${failed}`) : '',
    flaky > 0 ? style.yellow(`${symbols.flaky} ${flaky}`) : '',
    skipped > 0 ? style.dim(`${symbols.skip} ${skipped}`) : '',
    style.dim(`${total} test${total === 1 ? '' : 's'} · ${formatDuration(duration)}`),
  ]
    .filter(Boolean)
    .join('  ');
}

/** One line about a run: `✔ shop · int  ✔ 8  ✘ 1  10 tests · 6.2s  5 min ago` – also shown by the menu. */
export function runLine(run: RunRecord, now = Date.now(), bold = false): string {
  const mark = run.summary.failed > 0 ? style.red(symbols.fail) : style.green(symbols.ok);
  const name = `${run.project.name} · ${run.stage}`;
  return `${mark} ${bold ? style.bold(name) : name}  ${counts(run)}  ${style.dim(ago(run.finished, now))}`;
}

function RowLine({ row, active, now }: { row: ResultRow; active: boolean; now: number }) {
  const pointer = active ? style.secondary('❯ ') : '  ';
  if (row.kind === 'run') {
    return (
      <Text wrap="truncate-end">
        {pointer}
        {runLine(row.run, now, active)}
      </Text>
    );
  }
  const mark = row.status === 'failed' ? style.red(symbols.fail) : style.yellow(symbols.flaky);
  const title = row.test.title.split(' › ').slice(-1)[0] ?? row.test.title;
  return (
    <Text wrap="truncate-end">
      {pointer}
      {'  '}
      {mark} {style.dim(row.test.location)} {active ? style.bold(title) : title}{' '}
      {style.dim(`· ${row.test.project}`)}
      {row.status === 'flaky' ? style.yellow(' · flaky') : ''}
    </Text>
  );
}

/**
 * The results of the last runs, one per project × stage: counts, failed and flaky tests with their error, and from
 * there re-run the failures, open a trace, debug a test or open the Serenity/JS or Playwright report.
 */
export function Results({
  runs,
  now = Date.now(),
  onDone,
}: {
  runs: RunRecord[];
  now?: number;
  onDone: (result: { value: ResultAction } | undefined) => void;
}) {
  const rows = useMemo(() => buildRows(runs), [runs]);
  const [cursor, setCursor] = useState(0);
  const [expanded, setExpanded] = useState(true);
  const [outcome, setOutcome] = useState<Outcome>({ state: 'open' });
  const active = useQuestionActive(outcome.state === 'open');
  const row = rows[cursor];
  const available = actionsFor(row);

  useInput(
    (input, key) => {
      if (isCancelKey(input, key)) {
        onDone(undefined);
        setOutcome({ state: 'cancelled' });
      } else if (key.upArrow || input === 'k') {
        setCursor(Math.max(0, cursor - 1));
      } else if (key.downArrow || input === 'j') {
        setCursor(Math.min(rows.length - 1, cursor + 1));
      } else if (key.return) {
        setExpanded(!expanded);
      } else {
        const chosen = available.find((candidate) => candidate.key === input);
        if (chosen) {
          onDone({ value: chosen.action });
          setOutcome({
            state: 'answered',
            summary: `${chosen.label} · ${chosen.action.run.project.name} · ${chosen.action.run.stage}`,
          });
        }
      }
    },
    { isActive: active },
  );

  const [start, end] = visibleWindow(rows.length, cursor, VISIBLE_ROWS);
  const details = row?.kind === 'test' && expanded ? (row.test.details ?? row.test.error) : '';
  const hint = [
    '↑↓ move',
    ...(row?.kind === 'test' ? [`Enter ${expanded ? 'hide' : 'show'} error`] : []),
    ...available.map((candidate) => `${candidate.key} ${candidate.label}`),
    'Esc back',
  ].join(' · ');

  return (
    <Frame message="Results of the last runs" outcome={outcome} hint={hint}>
      <Box flexDirection="column">
        {start > 0 ? <Text>{style.dim(`  ↑ ${start} more`)}</Text> : null}
        {rows.slice(start, end).map((current, offset) => (
          <RowLine key={start + offset} row={current} active={start + offset === cursor} now={now} />
        ))}
        {end < rows.length ? <Text>{style.dim(`  ↓ ${rows.length - end} more`)}</Text> : null}
      </Box>
      {details ? (
        <Box marginTop={1} borderStyle="round" borderColor="red" paddingX={1} flexDirection="column">
          <Text>{style.red(details)}</Text>
        </Box>
      ) : null}
    </Frame>
  );
}
