import fs from 'node:fs';
import path from 'node:path';

import { Box, Text } from 'ink';
import { useEffect, useState } from 'react';

import { openInEditor } from '../../../commands/check.js';
import { writeTagsCache } from '../../../commands/completion.js';
import { debug } from '../../../commands/debug.js';
import { tagCounts } from '../../../commands/list.js';
import { ownStages } from '../../../project.js';
import { style } from '../../../ui/theme.js';
import type { ProjectInfo } from '../../../workspace.js';
import { visibleWindow } from '../../components/Select.js';
import { useApi, useAppState, useContentSize, useHints, useScreenInput, useScreenState } from '../context.js';
import { plural, Title, useProjects } from './common.js';
import { nodeArgs, parentIndex, type TreeNode, visibleNodes } from './treeModel.js';

/** The file of a test on disk: Playwright reports it relative to the test folder (`spec/`). */
export function specPath(project: ProjectInfo, file: string): string {
  const candidates = [path.join(project.root, 'spec', file), path.join(project.root, file)];
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? candidates[0]!;
}

function NodeLine({ node, active, expanded }: { node: TreeNode; active: boolean; expanded: boolean }) {
  const pointer = active ? style.secondary('❯ ') : '  ';
  const indent = '  '.repeat(node.depth);
  const arrow = (open: boolean) => style.dim(open ? '▾' : '▸');
  switch (node.kind) {
    case 'project': {
      const info = node.loading
        ? style.dim('reading tests …')
        : node.overview
          ? style.dim(
              `${plural(node.overview.catalog.tests.length, 'test')} · ${plural(node.overview.environments.length, 'stage')} · ${node.overview.browsers.join(', ') || 'api'}`,
            )
          : style.dim(node.project.description ?? '');
      return (
        <Text wrap="truncate-end">
          {pointer}
          {arrow(expanded)}{' '}
          {active ? style.bold(style.accent(node.project.name)) : style.accent(node.project.name)} {info}
        </Text>
      );
    }
    case 'stages':
      return (
        <Text wrap="truncate-end">
          {pointer}
          {indent}
          {style.dim('stages ')}
          {node.overview.environments
            .map((environment) =>
              environment.production ? style.red(`${environment.name} ⚠`) : environment.name,
            )
            .join(style.dim(' · '))}
        </Text>
      );
    case 'file':
      return (
        <Text wrap="truncate-end">
          {pointer}
          {indent}
          {arrow(expanded)} {active ? style.bold(style.secondary(node.file)) : style.secondary(node.file)}{' '}
          {style.dim(`(${node.tests.length})`)}
        </Text>
      );
    case 'test': {
      const title = node.test.title.split(' › ').slice(-1)[0] ?? node.test.title;
      return (
        <Text wrap="truncate-end">
          {pointer}
          {indent}
          {active ? style.bold(title) : title} {style.dim(`:${node.test.line}`)}
          {node.test.tags.length > 0 ? ` ${style.accent(node.test.tags.join(' '))}` : ''}
        </Text>
      );
    }
  }
}

/** Projects, their stages, spec files and tests as a tree – run, debug or open any of them. */
export function Tree() {
  const api = useApi();
  const { projects } = useProjects();
  const stage = useAppState((state) => state.scope.stage);
  const overviews = useAppState((state) => state.overviews);
  const { height } = useContentSize();
  const [expandedList, setExpanded] = useScreenState<string[]>('tree.expanded', () =>
    projects.length === 1 ? [`p:${projects[0]!.name}`] : [],
  );
  const [cursor, setCursor] = useScreenState('tree.cursor', 0);
  const [loading, setLoading] = useState<ReadonlySet<string>>(new Set());
  const [error, setError] = useState<string>();
  const expanded = new Set(expandedList);
  const nodes = visibleNodes(projects, overviews, expanded, loading);
  const current = Math.min(cursor, Math.max(0, nodes.length - 1));
  const node = nodes[current];

  const load = (project: ProjectInfo, refresh = false) => {
    setLoading((names) => new Set([...names, project.name]));
    setError(undefined);
    api
      .overview(project, { refresh })
      .then((overview) =>
        writeTagsCache(
          project.root,
          tagCounts(overview.catalog.tests).map(([tag]) => tag),
        ),
      )
      .catch((problem: unknown) => setError(problem instanceof Error ? problem.message : String(problem)))
      .finally(() => setLoading((names) => new Set([...names].filter((name) => name !== project.name))));
  };

  // an expanded project needs its tests
  const missing = projects
    .filter((project) => expanded.has(`p:${project.name}`) && !overviews[project.name])
    .map((project) => project.name)
    .join(',');
  useEffect(() => {
    if (error) {
      return;
    }
    for (const project of projects.filter((candidate) => missing.split(',').includes(candidate.name))) {
      if (!loading.has(project.name)) {
        load(project);
      }
    }
  }, [missing]);

  const toggle = (id: string, open: boolean) =>
    setExpanded(
      open ? [...new Set([...expandedList, id])] : expandedList.filter((candidate) => candidate !== id),
    );

  // the session's stage where the project has it, else the project's default stage
  const stageOf = (project: ProjectInfo) => {
    const overview = overviews[project.name];
    return overview ? ownStages(overview.environments, stage).env : stage;
  };
  const runNode = async (target: TreeNode) => {
    const env = stageOf(target.project);
    if (await api.guardProduction([target.project], env)) {
      api.startRun([target.project], { env, extraArgs: nodeArgs(target) });
    }
  };
  const debugNode = async (target: TreeNode) => {
    const args = nodeArgs(target);
    const env = stageOf(target.project);
    if (await api.guardProduction([target.project], env)) {
      await api.terminal(`Debugging ${args[0] ?? target.project.name}`, () =>
        debug(target.project.root, { env, target: args[0] }),
      );
    }
  };

  useHints('↑↓ move · →/Enter open · ← close · r run · d debug · e editor · R re-read');

  useScreenInput((input, key) => {
    if (!node) {
      return false;
    }
    if (key.upArrow) {
      setCursor(Math.max(0, current - 1));
    } else if (key.downArrow) {
      setCursor(Math.min(nodes.length - 1, current + 1));
    } else if (key.pageUp || key.pageDown) {
      setCursor(Math.min(Math.max(0, current + (key.pageUp ? -1 : 1) * (height - 3)), nodes.length - 1));
    } else if (key.rightArrow || key.return) {
      if (node.kind === 'project' || node.kind === 'file') {
        toggle(node.id, !(key.return && expanded.has(node.id)));
      }
    } else if (key.leftArrow) {
      if ((node.kind === 'project' || node.kind === 'file') && expanded.has(node.id)) {
        toggle(node.id, false);
      } else {
        setCursor(parentIndex(nodes, current));
      }
    } else if (input === 'r' && node.kind !== 'stages') {
      void runNode(node);
    } else if (input === 'd' && (node.kind === 'file' || node.kind === 'test')) {
      void debugNode(node);
    } else if (input === 'e' && (node.kind === 'file' || node.kind === 'test')) {
      const file = specPath(node.project, node.kind === 'file' ? node.file : node.test.file);
      void api.terminal(`Editing ${path.basename(file)} – close the editor to come back`, () =>
        openInEditor(file),
      );
    } else if (input === 'R') {
      load(node.project, true);
    } else {
      return false;
    }
    return true;
  });

  const rows = Math.max(3, height - 4);
  const [start, end] = visibleWindow(nodes.length, current, rows);
  return (
    <Box flexDirection="column">
      <Title
        title="Projects & tests"
        subtitle={stage ? `r runs in stage ${stage}` : 'r runs in the default stage (S chooses one)'}
      />
      {projects.length === 0 ? <Text>{style.yellow('No COVA project in this folder.')}</Text> : null}
      {error ? <Text wrap="truncate-end">{style.red(error.split('\n')[0]!)}</Text> : null}
      {start > 0 ? <Text>{style.dim(`  ↑ ${start} more`)}</Text> : null}
      {nodes.slice(start, end).map((candidate, offset) => (
        <NodeLine
          key={candidate.id}
          node={candidate}
          active={start + offset === current}
          expanded={expanded.has(candidate.id)}
        />
      ))}
      {end < nodes.length ? <Text>{style.dim(`  ↓ ${nodes.length - end} more`)}</Text> : null}
    </Box>
  );
}
