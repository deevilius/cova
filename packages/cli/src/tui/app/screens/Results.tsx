import { Box, Text } from 'ink';
import { useMemo, useState } from 'react';

import { debug } from '../../../commands/debug.js';
import { showTrace } from '../../../commands/report.js';
import { type HistoryEntry, historyOf, readHistory } from '../../../ui/history.js';
import { bar, formatDuration, inkColor, sparkline, style, symbols } from '../../../ui/theme.js';
import { visibleWindow } from '../../components/Select.js';
import {
  actionsFor,
  ago,
  collectRuns,
  type ResultAction,
  type ResultRow,
  type RunRecord,
} from '../../results/model.js';
import { useApi, useContentSize, useHints, useScreenInput, useScreenState } from '../context.js';
import { openReport } from '../reports.js';
import { plural, Title, useProjects } from './common.js';

const RUNS_WIDTH = 36;

/** The failed and flaky tests of a run, as rows of the right pane. */
export function testRows(run: RunRecord | undefined): Array<Extract<ResultRow, { kind: 'test' }>> {
  if (!run) {
    return [];
  }
  return [
    ...run.summary.failures.map((test) => ({ kind: 'test' as const, run, test, status: 'failed' as const })),
    ...run.summary.flakes.map((test) => ({ kind: 'test' as const, run, test, status: 'flaky' as const })),
  ];
}

function countsLine(run: RunRecord): string {
  const { passed, failed, flaky, skipped, duration } = run.summary;
  return [
    style.green(`${symbols.ok} ${passed}`),
    failed > 0 ? style.red(`${symbols.fail} ${failed}`) : '',
    flaky > 0 ? style.yellow(`${symbols.flaky} ${flaky}`) : '',
    skipped > 0 ? style.dim(`${symbols.skip} ${skipped}`) : '',
    style.dim(formatDuration(duration)),
  ]
    .filter(Boolean)
    .join(' ');
}

/** The outcome of a run as one coloured cell: green, yellow (flaky) or red. */
const outcome = (entry: HistoryEntry) =>
  entry.failed > 0 ? style.red('█') : entry.flaky > 0 ? style.yellow('█') : style.green('█');

/** Passed, flaky, failed and skipped tests of a run as one bar. */
export function resultBar(run: RunRecord, width: number): string {
  const { passed, failed, flaky, skipped } = run.summary;
  return bar(passed + failed + flaky + skipped, width, [
    [passed, style.green],
    [flaky, style.yellow],
    [failed, style.red],
    [skipped, style.dim],
  ]);
}

/** The trend of a project in a stage: outcome of each run and their durations, oldest first. */
export function trendLine(history: HistoryEntry[]): string | undefined {
  if (history.length < 2) {
    return undefined;
  }
  return `${history.map(outcome).join('')} ${style.secondary(sparkline(history.map((entry) => entry.duration)))} ${style.dim('last ' + history.length + ' runs')}`;
}

/**
 * Results of the last runs as master / detail: runs on the left, their failed and flaky tests on the right, the
 * error of the test under the cursor below – and from there re-run, trace, debug and reports.
 */
export function Results() {
  const api = useApi();
  const { projects, scoped } = useProjects();
  const { width, height } = useContentSize();
  const runs = useMemo(() => collectRuns(scoped ? [scoped] : projects), [scoped, projects]);
  const [position, setPosition] = useScreenState('results.position', {
    run: 0,
    test: 0,
    pane: 'runs' as 'runs' | 'tests',
  });
  const [now] = useState(Date.now());
  const history = useMemo(() => readHistory(), []);
  const runIndex = Math.min(position.run, Math.max(0, runs.length - 1));
  const run = runs[runIndex];
  const tests = testRows(run);
  const testIndex = Math.min(position.test, Math.max(0, tests.length - 1));
  const row: ResultRow | undefined =
    position.pane === 'tests' && tests[testIndex] ? tests[testIndex] : run ? { kind: 'run', run } : undefined;
  const available = actionsFor(row);

  useHints(
    ['↑↓ move · ←→ pane', ...available.map((candidate) => `${candidate.key} ${candidate.label}`)].join(' · '),
  );

  const carryOut = async (action: ResultAction) => {
    const { project, stage } = action.run;
    switch (action.kind) {
      case 'rerun':
        if (await api.guardProduction([project], stage)) {
          api.startRun([project], { env: stage, lastFailed: true });
        }
        return;
      case 'serenity':
      case 'playwright':
        await openReport(api, project, stage, action.kind === 'playwright');
        return;
      case 'trace':
        await api.terminal('Trace viewer – close it to come back', () =>
          showTrace(project.root, action.trace),
        );
        return;
      case 'debug':
        if (await api.guardProduction([project], stage)) {
          await api.terminal(`Debugging ${action.test.location}`, () =>
            debug(project.root, { env: stage, target: action.test.location }),
          );
        }
    }
  };

  useScreenInput((input, key) => {
    if (key.leftArrow) {
      setPosition({ ...position, pane: 'runs' });
    } else if ((key.rightArrow || key.return) && position.pane === 'runs' && tests.length > 0) {
      setPosition({ ...position, pane: 'tests', test: 0 });
    } else if (key.upArrow || key.downArrow) {
      const delta = key.upArrow ? -1 : 1;
      if (position.pane === 'runs') {
        setPosition({ ...position, run: Math.min(Math.max(0, runIndex + delta), runs.length - 1), test: 0 });
      } else {
        setPosition({ ...position, test: Math.min(Math.max(0, testIndex + delta), tests.length - 1) });
      }
    } else if (key.escape && position.pane === 'tests') {
      setPosition({ ...position, pane: 'runs' });
    } else {
      const chosen = available.find((candidate) => candidate.key === input);
      if (!chosen) {
        return false;
      }
      void carryOut(chosen.action);
    }
    return true;
  });

  if (runs.length === 0) {
    return (
      <Box flexDirection="column">
        <Title title="Results" />
        <Text>{style.yellow('No results yet – run tests first (r).')}</Text>
      </Box>
    );
  }

  const listRows = Math.max(3, height - 3);
  const [runStart, runEnd] = visibleWindow(runs.length, runIndex, listRows);
  const testsHeight = Math.max(3, Math.floor((height - 3) / 2));
  const [testStart, testEnd] = visibleWindow(tests.length, testIndex, testsHeight);
  const selectedTest = position.pane === 'tests' ? tests[testIndex] : tests[0];
  const details = selectedTest ? (selectedTest.test.details ?? selectedTest.test.error ?? '') : '';
  const rightWidth = Math.max(20, width - RUNS_WIDTH - 1);

  return (
    <Box flexDirection="column">
      <Title
        title="Results"
        subtitle={`${plural(runs.length, 'run')}${scoped ? ` of ${scoped.name}` : ''} · last run of every project × stage`}
      />
      <Box flexDirection="row">
        <Box
          flexDirection="column"
          width={RUNS_WIDTH}
          borderStyle="single"
          borderTop={false}
          borderBottom={false}
          borderLeft={false}
          borderColor={inkColor(position.pane === 'runs' ? 'focus' : 'frame')}
        >
          {runs.slice(runStart, runEnd).map((candidate, offset) => {
            const active = runStart + offset === runIndex;
            const mark = candidate.summary.failed > 0 ? style.red(symbols.fail) : style.green(symbols.ok);
            const name = `${candidate.project.name} · ${candidate.stage}`;
            return (
              <Box key={name} flexDirection="column">
                <Text wrap="truncate-end">
                  {active ? style.secondary(position.pane === 'runs' ? '❯ ' : '› ') : '  '}
                  {mark} {active ? style.bold(name) : name} {style.dim(ago(candidate.finished, now))}
                </Text>
                {active ? (
                  <Box flexDirection="column">
                    <Text wrap="truncate-end">
                      {'    '}
                      {countsLine(candidate)}
                    </Text>
                    <Text>
                      {'    '}
                      {resultBar(candidate, RUNS_WIDTH - 6)}
                    </Text>
                    {trendLine(historyOf(history, candidate.project.name, candidate.stage)) ? (
                      <Text wrap="truncate-end">
                        {'    '}
                        {trendLine(historyOf(history, candidate.project.name, candidate.stage))}
                      </Text>
                    ) : null}
                  </Box>
                ) : null}
              </Box>
            );
          })}
        </Box>
        <Box flexDirection="column" paddingLeft={1} width={rightWidth}>
          {tests.length === 0 ? (
            <Text>{style.green(`${symbols.ok} Nothing failed, nothing flaky.`)}</Text>
          ) : (
            <Box flexDirection="column" height={testsHeight + 1}>
              <Text>
                {style.dim(`${run!.summary.failures.length} failed · ${run!.summary.flakes.length} flaky`)}
              </Text>
              {tests.slice(testStart, testEnd).map((test, offset) => {
                const active = position.pane === 'tests' && testStart + offset === testIndex;
                const mark = test.status === 'failed' ? style.red(symbols.fail) : style.yellow(symbols.flaky);
                const title = test.test.title.split(' › ').slice(-1)[0] ?? test.test.title;
                return (
                  <Text key={testStart + offset} wrap="truncate-end">
                    {active ? style.secondary('❯ ') : '  '}
                    {mark} {active ? style.bold(title) : title}{' '}
                    {style.dim(`${test.test.location} · ${test.test.project}`)}
                  </Text>
                );
              })}
            </Box>
          )}
          {details ? (
            <Box
              borderStyle="round"
              borderColor={inkColor('danger')}
              paddingX={1}
              flexDirection="column"
              height={Math.max(3, height - testsHeight - 5)}
              overflow="hidden"
            >
              <Text>{style.red(details)}</Text>
            </Box>
          ) : null}
          <Box marginTop={tests.length === 0 ? 1 : 0}>
            <Text wrap="truncate-end">
              {style.dim(available.map((candidate) => `${candidate.key} ${candidate.label}`).join(' · '))}
            </Text>
          </Box>
        </Box>
      </Box>
    </Box>
  );
}
