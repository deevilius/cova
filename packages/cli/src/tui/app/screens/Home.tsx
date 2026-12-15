import { Box, Text } from 'ink';
import { useMemo } from 'react';

import { findCopilot, listPlans } from '../../../commands/agent.js';
import { historyOf, readHistory } from '../../../ui/history.js';
import { banner, inkColor, style, symbols, voice } from '../../../ui/theme.js';
import type { ProjectInfo } from '../../../workspace.js';
import { collectRuns, type RunRecord } from '../../results/model.js';
import { runLine } from '../../results/Results.js';
import { useApi, useAppState, useContentSize } from '../context.js';
import { useProjects } from './common.js';
import { resultBar, trendLine } from './Results.js';

/** What the start screen shows: computed once from the results, the history and the projects on disk. */
export interface HomeData {
  latest?: RunRecord;
  trend?: string;
  unstable: Array<{ title: string; project: string; status: 'failed' | 'flaky' }>;
  plans: Array<{ project: string; plan: string }>;
  projects: number;
  copilot: boolean;
}

export function homeData(projects: ProjectInfo[]): HomeData {
  const runs = collectRuns(projects);
  const latest = runs[0];
  const history = readHistory();
  const unstable = runs.flatMap((run) => [
    ...run.summary.failures.map((test) => ({
      title: test.title.split(' › ').at(-1) ?? test.title,
      project: run.project.name,
      status: 'failed' as const,
    })),
    ...run.summary.flakes.map((test) => ({
      title: test.title.split(' › ').at(-1) ?? test.title,
      project: run.project.name,
      status: 'flaky' as const,
    })),
  ]);
  return {
    latest,
    trend: latest ? trendLine(historyOf(history, latest.project.name, latest.stage)) : undefined,
    unstable,
    plans: projects.flatMap((project) =>
      listPlans(project.root).map((plan) => ({ project: project.name, plan })),
    ),
    projects: projects.length,
    copilot: Boolean(findCopilot()),
  };
}

/** A small framed box of the start screen. */
function Tile({ title, width, lines }: { title: string; width: number; lines: string[] }) {
  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor={inkColor('frame')}
      paddingX={1}
      width={width}
    >
      <Text wrap="truncate-end">{style.bold(style.accent(title))}</Text>
      {lines.map((line, index) => (
        <Text key={index} wrap="truncate-end">
          {line}
        </Text>
      ))}
    </Box>
  );
}

const SHOWN = 3;

/** The start screen: the last run, unstable tests, the set-up and the test plans – and where to begin. */
export function Home() {
  const { version } = useApi();
  const { width, height } = useContentSize();
  const { projects, scoped } = useProjects();
  const stage = useAppState((state) => state.scope.stage);
  const data = useMemo(() => homeData(projects), [projects]);
  const logo = banner(version).split('\n').filter(Boolean);
  const half = Math.floor((width - 1) / 2);

  const lastRun = data.latest
    ? [
        runLine(data.latest),
        resultBar(data.latest, half - 4),
        data.trend ?? style.dim('the trend shows after two runs'),
      ]
    : [style.dim('No runs yet.'), `${style.accent('r')} runs tests`];
  const unstable =
    data.unstable.length > 0
      ? [
          ...data.unstable
            .slice(0, SHOWN)
            .map(
              (test) =>
                `${test.status === 'failed' ? style.red(symbols.fail) : style.yellow(symbols.flaky)} ${test.title} ${style.dim(test.project)}`,
            ),
          data.unstable.length > SHOWN
            ? style.dim(`+${data.unstable.length - SHOWN} more · o results`)
            : style.dim('o results'),
        ]
      : [
          style.green(`${symbols.ok} Nothing failed, nothing flaky.`),
          style.dim('in the last run of every stage'),
        ];
  const setup = [
    `${style.green(symbols.ok)} ${style.bold(scoped?.name ?? 'no project')} on ${style.bold(stage ?? 'its first stage')} ${style.dim('· P switches')}`,
    data.copilot
      ? `${style.green(symbols.ok)} GitHub Copilot CLI – the agents chat here`
      : `${style.yellow(symbols.warn)} no Copilot CLI – the agents give you a prompt`,
    style.dim(`${style.accent('k')} checks machine, stages and secrets`),
  ];
  const plans =
    data.plans.length > 0
      ? [
          ...data.plans
            .slice(0, SHOWN - 1)
            .map((entry) => `${style.secondary(symbols.bullet)} ${entry.plan} ${style.dim(entry.project)}`),
          style.dim(
            `${data.plans.length} plan${data.plans.length === 1 ? '' : 's'} · ${style.accent('w')} writes the tests`,
          ),
        ]
      : [style.dim('No test plans yet.'), `${style.accent('l')} plans tests from a user story`];

  return (
    <Box flexDirection="column">
      {height >= 30 ? logo.map((line, index) => <Text key={index}>{line}</Text>) : null}
      <Text>{style.bold(voice.greeting)}</Text>
      <Box flexDirection="row" gap={1} marginTop={1}>
        <Tile title="Last run" width={half} lines={lastRun} />
        <Tile title="Unstable tests" width={half} lines={unstable} />
      </Box>
      <Box flexDirection="row" gap={1}>
        <Tile title="Set-up" width={half} lines={setup} />
        <Tile title="Test plans" width={half} lines={plans} />
      </Box>
      <Box marginTop={1}>
        <Text wrap="truncate-end">
          {style.dim('Press the letter of a menu entry, or move with ↑↓ and Enter. ')}
          {style.accent('P')}
          {style.dim(' switches the project, ')}
          {style.accent('S')}
          {style.dim(' the stage, ')}
          {style.accent(':')}
          {style.dim(' finds anything, ')}
          {style.accent('?')}
          {style.dim(' shows all keys.')}
        </Text>
      </Box>
    </Box>
  );
}
