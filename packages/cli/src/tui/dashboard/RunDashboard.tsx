import { Box, Text, useApp, useInput } from 'ink';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { pad, style, symbols } from '../../ui/theme.js';
import { visibleWindow } from '../components/Select.js';
import { allFailures, countsOf, type DashboardState, type Lane, logLines, type RunState } from './model.js';

export interface Store {
  get: () => DashboardState;
  set: (update: (state: DashboardState) => DashboardState) => void;
  subscribe: (listener: () => void) => () => void;
}

const BAR_WIDTH = 24;
const RUNNING_SHOWN = 5;
const FAILURES_SHOWN = 6;
const LOG_SHOWN = 8;
export const SPINNER = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/** `4.2s`, `1:05` */
export function formatDuration(ms: number): string {
  const seconds = ms / 1000;
  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
}

/** A progress bar: green while all is well, red as soon as something failed. */
export function bar(done: number, total: number, failed: boolean, width = BAR_WIDTH): string {
  const filled = total > 0 ? Math.min(width, Math.round((done / total) * width)) : 0;
  const color = failed ? style.red : style.green;
  return color('█'.repeat(filled)) + style.dim('░'.repeat(width - filled));
}

export function countsText(counts: {
  passed: number;
  failed: number;
  flaky: number;
  skipped: number;
}): string {
  return [
    style.green(`${symbols.ok} ${counts.passed}`),
    counts.failed > 0 ? style.red(`${symbols.fail} ${counts.failed}`) : '',
    counts.flaky > 0 ? style.yellow(`${symbols.flaky} ${counts.flaky}`) : '',
    counts.skipped > 0 ? style.dim(`${symbols.skip} ${counts.skipped}`) : '',
  ]
    .filter(Boolean)
    .join('  ');
}

export function RunHeader({ run, now }: { run: RunState; now: number }) {
  const counts = countsOf(run);
  const elapsed = run.duration ?? now - run.startedAt;
  const mark =
    run.status !== 'done'
      ? style.accent(SPINNER[Math.floor(now / 100) % SPINNER.length]!)
      : run.exitCode === 0
        ? style.green(symbols.ok)
        : run.exitCode === 130
          ? style.yellow(symbols.skip)
          : style.red(symbols.fail);
  const progress = run.status === 'starting' ? style.dim('starting …') : `${counts.done}/${run.total}`;
  return (
    <Text>
      {mark} {style.bold(run.project)} {style.dim('·')} {run.stage}
      {'  '}
      {progress}
      {'  '}
      {countsText(counts)}
      {'  '}
      {style.dim(formatDuration(elapsed))}
      {run.retries > 0 ? style.dim(`  ${run.retries} retr${run.retries === 1 ? 'y' : 'ies'}`) : ''}
      {run.exitCode === 130 ? style.yellow('  stopped') : ''}
    </Text>
  );
}

export function LaneLine({ lane, width }: { lane: Lane; width: number }) {
  const done = lane.passed + lane.failed + lane.flaky + lane.skipped;
  return (
    <Text>
      {'  '}
      {pad(lane.name, width)} {bar(done, lane.total, lane.failed > 0)} {pad(`${done}/${lane.total}`, 7)}{' '}
      {countsText(lane)}
    </Text>
  );
}

/**
 * The live dashboard of `cova run`: per run (project × stage) the progress of every Playwright project
 * (stage × browser), the tests running right now, the failures with their error, and Playwright's own output on
 * demand. Keys: ↑/↓ choose a failure, Enter shows its error, l toggles the log, Ctrl+C stops the run.
 */
export function RunDashboard({ store, onInterrupt }: { store: Store; onInterrupt: () => void }) {
  const state = useSyncExternalStore(store.subscribe, store.get);
  const { exit } = useApp();
  const [now, setNow] = useState(Date.now());
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [showLog, setShowLog] = useState(false);
  const [stopping, setStopping] = useState(false);

  useEffect(() => {
    if (state.finished) {
      exit();
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(timer);
  }, [state.finished, exit]);

  const failures = allFailures(state);

  useInput(
    (input, key) => {
      if (key.ctrl && input === 'c') {
        setStopping(true);
        onInterrupt();
      } else if (key.upArrow || input === 'k') {
        setSelected((index) => Math.max(0, index - 1));
      } else if (key.downArrow || input === 'j') {
        setSelected((index) => Math.min(Math.max(0, failures.length - 1), index + 1));
      } else if (key.return) {
        setExpanded((current) => !current);
      } else if (input === 'l') {
        setShowLog((current) => !current);
      }
    },
    { isActive: !state.finished },
  );

  const current = state.runs.at(-1);
  const live = current && current.status !== 'done' && !state.finished ? current : undefined;
  const laneWidth = Math.max(0, ...(live?.lanes.map((lane) => lane.name.length) ?? [0]));
  const cursor = Math.min(selected, Math.max(0, failures.length - 1));
  const [start, end] = visibleWindow(failures.length, cursor, FAILURES_SHOWN);

  return (
    <Box flexDirection="column">
      {state.runs.map((run, index) => (
        <RunHeader key={index} run={run} now={now} />
      ))}

      {live ? (
        <Box flexDirection="column">
          {live.lanes.map((lane) => (
            <LaneLine key={lane.name} lane={lane} width={laneWidth} />
          ))}
          {live.running.length > 0 ? (
            <Box flexDirection="column" marginTop={1}>
              <Text>{style.dim(`Running (${live.running.length})`)}</Text>
              {live.running.slice(0, RUNNING_SHOWN).map((test) => (
                <Text key={test.id} wrap="truncate-end">
                  {'  '}
                  {style.secondary(symbols.info)} {style.dim(test.location)} {test.title}{' '}
                  {style.dim(`${formatDuration(now - test.startedAt)} · ${test.project}`)}
                  {test.retry > 0 ? style.yellow(` · retry ${test.retry}`) : ''}
                </Text>
              ))}
              {live.running.length > RUNNING_SHOWN ? (
                <Text>{style.dim(`  … ${live.running.length - RUNNING_SHOWN} more`)}</Text>
              ) : null}
            </Box>
          ) : null}
        </Box>
      ) : null}

      {failures.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Text>{style.red(`Failed (${failures.length})`)}</Text>
          {failures.slice(start, end).map((failure, offset) => {
            const index = start + offset;
            const active = !state.finished && index === cursor;
            return (
              <Box key={index} flexDirection="column">
                <Text wrap="truncate-end">
                  {active ? style.secondary('❯ ') : '  '}
                  {style.red(symbols.fail)} {style.dim(failure.location)} {failure.title}{' '}
                  {style.dim(`· ${failure.project}`)}
                </Text>
                {active && expanded && failure.error ? (
                  <Box marginLeft={4} flexDirection="column">
                    <Text>{style.red(failure.error)}</Text>
                  </Box>
                ) : null}
              </Box>
            );
          })}
          {end < failures.length ? <Text>{style.dim(`  ↓ ${failures.length - end} more`)}</Text> : null}
        </Box>
      ) : null}

      {showLog && !state.finished ? (
        <Box flexDirection="column" marginTop={1} borderStyle="round" borderColor="gray" paddingX={1}>
          {logLines(state)
            .slice(-LOG_SHOWN)
            .map((line, index) => (
              <Text key={index} wrap="truncate-end">
                {line}
              </Text>
            ))}
        </Box>
      ) : null}

      {!state.finished ? (
        <Box marginTop={1}>
          <Text>
            {style.dim(
              stopping
                ? 'Stopping …'
                : `${failures.length > 0 ? '↑↓ failures · Enter error · ' : ''}l log · Ctrl+C stop`,
            )}
          </Text>
        </Box>
      ) : null}
    </Box>
  );
}
