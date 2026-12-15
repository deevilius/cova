import { Box, Text } from 'ink';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { findCopilot } from '../../../commands/agent.js';
import { fitStages, type ProjectRun, runProjectsMonitored } from '../../../runProjects.js';
import { bar, inkColor, style, symbols } from '../../../ui/theme.js';
import { visibleWindow } from '../../components/Select.js';
import { createStore } from '../../dashboard/index.js';
import {
  allFailures,
  appendLog,
  applyEvent,
  beginRun,
  countsOf,
  type DashboardState,
  endRun,
  finish,
  logLines,
} from '../../dashboard/model.js';
import { formatDuration, LaneLine, RunHeader, type Store } from '../../dashboard/RunDashboard.js';
import { refreshLastRun } from '../runs.js';
import { openReport } from '../reports.js';
import { useApi, useContentSize, useHints, useScreenInput, useScreenState } from '../context.js';
import * as model from '../model.js';
import type { RunRequest } from '../model.js';
import { Title } from './common.js';

const RUNNING_SHOWN = 4;

/** All runs together: tests done of all, and how they ended. */
export function overall(state: DashboardState) {
  return state.runs.reduce(
    (sum, run) => {
      const counts = countsOf(run);
      return {
        total: sum.total + run.total,
        done: sum.done + counts.done,
        passed: sum.passed + counts.passed,
        failed: sum.failed + counts.failed,
        flaky: sum.flaky + counts.flaky,
        skipped: sum.skipped + counts.skipped,
      };
    },
    { total: 0, done: 0, passed: 0, failed: 0, flaky: 0, skipped: 0 },
  );
}

/** The progress of the whole run as a bar and a tile per outcome. */
function Progress({ state, width }: { state: DashboardState; width: number }) {
  const sum = overall(state);
  if (sum.total === 0) {
    return null;
  }
  const percent = Math.round((sum.done / sum.total) * 100);
  const label = ` ${sum.done}/${sum.total} · ${percent}%`;
  const tiles = [
    style.onGreen(` ${symbols.ok} ${sum.passed} passed `),
    sum.failed > 0
      ? style.onRed(` ${symbols.fail} ${sum.failed} failed `)
      : style.dim(` ${symbols.fail} 0 failed `),
    sum.flaky > 0 ? style.onAccent(` ${symbols.flaky} ${sum.flaky} flaky `) : '',
    sum.skipped > 0 ? style.onGray(` ${symbols.skip} ${sum.skipped} skipped `) : '',
  ].filter(Boolean);
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text>
        {bar(sum.total, Math.max(10, width - label.length - 1), [
          [sum.passed, style.green],
          [sum.flaky, style.yellow],
          [sum.failed, style.red],
          [sum.skipped, style.dim],
        ])}
        {style.bold(label)}
      </Text>
      <Text>{tiles.join(' ')}</Text>
    </Box>
  );
}

interface LiveRun {
  store: Store;
  done?: { runs: ProjectRun[]; summaries: string[]; stopped: boolean };
}

/** Starts the run of a request once; the result stays in the screen state, so it survives leaving the screen. */
function useLiveRun(request: RunRequest): LiveRun {
  const api = useApi();
  const [live, setLive] = useScreenState<LiveRun | undefined>(`live.${request.id}`, undefined);
  useEffect(() => {
    if (live) {
      return;
    }
    const store = createStore();
    setLive({ store });
    const board = {
      beginRun: (project: string, stage: string) => store.set((state) => beginRun(state, project, stage)),
      event: (event: Parameters<typeof applyEvent>[1]) => store.set((state) => applyEvent(state, event)),
      output: (chunk: string) => store.set((state) => appendLog(state, chunk)),
      endRun: (exitCode: number) => store.set((state) => endRun(state, exitCode)),
    };
    void api
      .task('Running tests', async (signal) => {
        const fitted = await fitStages(request.projects, request.options.env);
        for (const project of fitted.skipped) {
          board.output(`${project.name} skipped – it has none of the stages ${request.options.env}\n`);
          api.toast(`${project.name} skipped – it has none of the stages ${request.options.env}.`, 'warn');
        }
        const result = await runProjectsMonitored(
          fitted.projects,
          request.options,
          board,
          signal,
          ...(fitted.stages ? [fitted.stages] : []),
        );
        return { ...result, stopped: signal.aborted };
      })
      .then((done) => {
        store.set(finish);
        setLive({ store, done: done ?? { runs: [], summaries: [], stopped: true } });
        refreshLastRun(api.store);
      });
  }, [request.id]);
  const [fallback] = useState(() => ({ store: createStore() }));
  return live ?? fallback;
}

/** A run, followed live: progress per browser, running tests, failures with their error, Playwright's output. */
export function Live({ request }: { request: RunRequest }) {
  const api = useApi();
  const { width, height } = useContentSize();
  const live = useLiveRun(request);
  const state = useSyncExternalStore(live.store.subscribe, live.store.get);
  const [now, setNow] = useState(Date.now());
  const [selected, setSelected] = useState(0);
  const [expanded, setExpanded] = useState(false);
  const [showLog, setShowLog] = useState(true);
  const [logOffset, setLogOffset] = useState(0);
  const done = live.done;

  useEffect(() => {
    if (done) {
      return;
    }
    const timer = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(timer);
  }, [done]);

  const failures = allFailures(state);
  const cursor = Math.min(selected, Math.max(0, failures.length - 1));
  const failed = done ? done.runs.some((run) => run.exitCode !== 0) : failures.length > 0;
  const lines = logLines(state);
  const logRows = showLog ? Math.max(4, Math.floor(height * 0.35)) : 0;
  const maxOffset = Math.max(0, lines.length - logRows);
  const offset = Math.min(logOffset, maxOffset);

  const projectOf = () => {
    const failure = failures[cursor];
    const name = failure?.run.split(' · ')[0];
    return request.projects.find((project) => project.name === name) ?? request.projects[0]!;
  };
  const stageOf = (projectName: string) =>
    done?.runs.filter((run) => run.project.name === projectName).at(-1)?.stage ?? request.options.env;

  const showReport = (playwright: boolean) => {
    const project = projectOf();
    void openReport(api, project, stageOf(project.name), playwright);
  };

  useHints(
    done
      ? [
          failures.length > 0 ? '↑↓ failures · Enter error' : '',
          failed ? 'r re-run failed' : '',
          's Serenity · p Playwright report',
          failed ? 'a ask the healer' : '',
          'o results · l log',
        ]
          .filter(Boolean)
          .join(' · ')
      : `${failures.length > 0 ? '↑↓ failures · Enter error · ' : ''}l log · PgUp/PgDn scroll log`,
  );

  useScreenInput((input, key) => {
    if (key.upArrow) {
      setSelected(Math.max(0, cursor - 1));
    } else if (key.downArrow) {
      setSelected(Math.min(Math.max(0, failures.length - 1), cursor + 1));
    } else if (key.return) {
      setExpanded(!expanded);
    } else if (input === 'l') {
      setShowLog(!showLog);
    } else if (key.pageUp) {
      setLogOffset(Math.min(maxOffset, offset + logRows));
    } else if (key.pageDown) {
      setLogOffset(Math.max(0, offset - logRows));
    } else if (done && input === 'r' && failed) {
      api.startRun(request.projects, { ...request.options, lastFailed: true });
    } else if (done && input === 's') {
      showReport(false);
    } else if (done && input === 'p') {
      showReport(true);
    } else if (done && input === 'a' && failed) {
      api.store.set((current) => model.openAgent(current, 'healer', { project: projectOf().name, spec: '' }));
      if (!findCopilot()) {
        api.toast('Copilot CLI not found – the AI screen shows the prompt for Copilot Chat.', 'warn');
      }
    } else if (done && input === 'o') {
      api.navigate({ id: 'results' });
    } else {
      return false;
    }
    return true;
  });

  const current = state.runs.at(-1);
  const running = current && current.status !== 'done' && !done ? current : undefined;
  const laneWidth = Math.max(0, ...(running?.lanes.map((lane) => lane.name.length) ?? [0]));
  const failureRows = Math.max(
    2,
    height -
      4 -
      state.runs.length -
      (running ? running.lanes.length + RUNNING_SHOWN + 2 : 0) -
      logRows -
      (done ? 3 : 0) -
      (expanded ? 6 : 0),
  );
  const [start, end] = visibleWindow(failures.length, cursor, failureRows);
  const subtitle = request.options.lastFailed ? 'only the tests that failed last time' : undefined;

  return (
    <Box flexDirection="column" height={height} overflow="hidden">
      <Title
        title={
          done
            ? done.stopped
              ? 'Run stopped'
              : failed
                ? 'Run finished – with failures'
                : 'Run finished – all green'
            : 'Running tests'
        }
        subtitle={subtitle}
      />
      {state.runs.length === 0 ? <Text>{style.dim('Starting Playwright …')}</Text> : null}
      <Progress state={state} width={width} />
      {state.runs.map((run, index) => (
        <RunHeader key={index} run={run} now={now} />
      ))}

      {running ? (
        <Box flexDirection="column">
          {running.lanes.map((lane) => (
            <LaneLine key={lane.name} lane={lane} width={laneWidth} />
          ))}
          {running.running.length > 0 ? (
            <Box flexDirection="column" marginTop={1}>
              <Text>{style.dim(`Running (${running.running.length})`)}</Text>
              {running.running.slice(0, RUNNING_SHOWN).map((test) => (
                <Text key={test.id} wrap="truncate-end">
                  {'  '}
                  {style.secondary(symbols.info)} {style.dim(test.location)} {test.title}{' '}
                  {style.dim(`${formatDuration(now - test.startedAt)} · ${test.project}`)}
                </Text>
              ))}
            </Box>
          ) : null}
        </Box>
      ) : null}

      {failures.length > 0 ? (
        <Box flexDirection="column" marginTop={1}>
          <Text>{style.red(`Failed (${failures.length})`)}</Text>
          {failures.slice(start, end).map((failure, index) => {
            const active = start + index === cursor;
            return (
              <Box key={start + index} flexDirection="column">
                <Text wrap="truncate-end">
                  {active ? style.secondary('❯ ') : '  '}
                  {style.red(symbols.fail)} {style.dim(failure.location)} {failure.title}{' '}
                  {style.dim(`· ${failure.project}`)}
                </Text>
                {active && expanded && failure.error ? (
                  <Box marginLeft={4} height={6} overflow="hidden">
                    <Text>{style.red(failure.error)}</Text>
                  </Box>
                ) : null}
              </Box>
            );
          })}
          {end < failures.length ? <Text>{style.dim(`  ↓ ${failures.length - end} more`)}</Text> : null}
        </Box>
      ) : null}

      {done ? (
        <Box marginTop={1} flexDirection="column">
          <Text>
            {done.stopped
              ? style.yellow(`${symbols.skip} Stopped – remaining runs were not started.`)
              : failed
                ? style.red(`${symbols.fail} Some tests failed.`)
                : style.green(`${symbols.ok} All green.`)}
            {style.dim(
              `  ${failed ? 'r re-run failed · a ask the healer · ' : ''}s Serenity · p Playwright · o results`,
            )}
          </Text>
        </Box>
      ) : null}

      <Box flexGrow={1} />
      {showLog ? (
        <Box
          flexDirection="column"
          borderStyle="single"
          borderColor={inkColor('frame')}
          borderLeft={false}
          borderRight={false}
          borderBottom={false}
          height={logRows + 1}
        >
          {lines
            .slice(Math.max(0, lines.length - offset - logRows), lines.length - offset)
            .map((line, index) => (
              <Text key={index} wrap="truncate-end">
                {line}
              </Text>
            ))}
        </Box>
      ) : null}
    </Box>
  );
}
