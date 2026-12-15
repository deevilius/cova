import { Box, Text } from 'ink';
import { useEffect, useState } from 'react';

import { type DoctorCheck, type DoctorItem, doctorItems, doctorVerdict } from '../../../commands/doctor.js';
import { ownStages } from '../../../project.js';
import { style, symbols, voice } from '../../../ui/theme.js';
import type { ProjectInfo } from '../../../workspace.js';
import { visibleWindow } from '../../components/Select.js';
import { useApi, useAppState, useContentSize, useHints, useScreenInput } from '../context.js';
import { Loading, projectChoices, Title, useProjects, useStages } from './common.js';

/** A line of the checklist. */
export type CheckRow =
  | { kind: 'heading'; text: string }
  | { kind: 'fact'; text: string }
  | { kind: 'check'; check: DoctorCheck; indent: number };

/** The items of `cova doctor` as lines of the checklist. */
export function checkRows(items: DoctorItem[]): CheckRow[] {
  return items.flatMap((item): CheckRow[] => {
    if (item.kind === 'section') {
      return [
        { kind: 'heading', text: item.title },
        ...item.checks.map((check) => ({ kind: 'check' as const, check, indent: 2 })),
      ];
    }
    if (item.kind === 'stage') {
      return [
        {
          kind: 'heading',
          text: `${item.name}${item.description ? style.dim(` · ${item.description}`) : ''}`,
        },
        ...item.facts.map(([label, value]) => ({
          kind: 'fact' as const,
          text: `${style.dim(label.padEnd(8))} ${value}`,
        })),
      ];
    }
    return [{ kind: 'check', check: item.check, indent: 4 }];
  });
}

const marks = {
  ok: style.green(symbols.ok),
  warn: style.yellow(symbols.warn),
  fail: style.red(symbols.fail),
};

/** Check setup: the checks of `cova doctor --setup`, ticking off as they come; Enter shows the fix. */
export function Doctor() {
  const api = useApi();
  const { projects, scoped } = useProjects();
  const sessionStage = useAppState((state) => state.scope.stage);
  const { height } = useContentSize();
  const [project, setProject] = useState<ProjectInfo | undefined>(
    scoped ?? (projects.length === 1 ? projects[0] : undefined),
  );
  const [items, setItems] = useState<DoctorItem[]>([]);
  const [running, setRunning] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [cursor, setCursor] = useState(0);
  const [open, setOpen] = useState(false);
  const [pick, setPick] = useState(0);
  // the session's stage where this project has it, else all its stages
  const stages = useStages(sessionStage ? project : undefined);
  const stage =
    sessionStage && stages.environments ? ownStages(stages.environments, sessionStage).env : sessionStage;
  const waiting = Boolean(sessionStage && !stages.environments && !stages.error);

  useEffect(() => {
    if (!project || waiting) {
      return;
    }
    let cancelled = false;
    setItems([]);
    setRunning(true);
    void api
      .capture(async () => {
        for await (const item of doctorItems(project.root, stage, { setup: true })) {
          if (cancelled) {
            return;
          }
          setItems((current) => [...current, item]);
        }
      })
      .then(({ error }) => {
        if (error && !cancelled) {
          setItems((current) => [...current, { kind: 'check', check: { status: 'fail', message: error } }]);
        }
        if (!cancelled) {
          setRunning(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [project?.root, stage, waiting, generation]);

  const rows = checkRows(items);
  const checks = rows.flatMap((row, index) => (row.kind === 'check' ? [index] : []));
  const current = Math.min(cursor, Math.max(0, checks.length - 1));
  const selected = rows[checks[current] ?? -1];

  useHints(
    project ? '↑↓ checks · Enter details · r check again · p other project' : '↑↓ choose · Enter check',
  );

  useScreenInput((input, key) => {
    if (!project) {
      if (key.upArrow || key.downArrow) {
        setPick(Math.min(Math.max(0, pick + (key.upArrow ? -1 : 1)), projects.length - 1));
      } else if (key.return && projects[pick]) {
        setProject(projects[pick]);
      } else {
        return false;
      }
      return true;
    }
    if (key.upArrow) {
      setCursor(Math.max(0, current - 1));
    } else if (key.downArrow) {
      setCursor(Math.min(checks.length - 1, current + 1));
    } else if (key.return) {
      setOpen(!open);
    } else if (input === 'r' && !running) {
      setGeneration(generation + 1);
    } else if (input === 'p' && projects.length > 1) {
      setProject(undefined);
    } else {
      return false;
    }
    return true;
  });

  if (!project) {
    const options = projectChoices(projects);
    return (
      <Box flexDirection="column">
        <Title title="Check setup" subtitle="which project?" />
        {options.map((option, index) => (
          <Text key={option.value}>
            {index === pick ? style.secondary('❯ ') : '  '}
            {index === pick ? style.bold(option.value) : option.value}
            {option.hint ? style.dim(`  ${option.hint}`) : ''}
          </Text>
        ))}
      </Box>
    );
  }

  const verdict = doctorVerdict(items);
  const detailRows =
    open && selected?.kind === 'check' && (selected.check.hint || selected.check.help) ? 3 : 0;
  const listRows = Math.max(3, height - 5 - detailRows);
  const focusRow = checks[current] ?? 0;
  const [start, end] = visibleWindow(rows.length, focusRow, listRows);

  return (
    <Box flexDirection="column">
      <Title
        title="Check setup"
        subtitle={`${project.name}${stage ? ` · ${stage}` : ' · all stages'} – machine, stages, secrets`}
      />
      {rows.slice(start, end).map((row, offset) => {
        const index = start + offset;
        if (row.kind === 'heading') {
          return (
            <Text key={index} wrap="truncate-end">
              {style.accent('◆')} {style.bold(row.text)}
            </Text>
          );
        }
        if (row.kind === 'fact') {
          return (
            <Text key={index} wrap="truncate-end">
              {'    '}
              {row.text}
            </Text>
          );
        }
        const active = index === focusRow;
        return (
          <Box key={index} flexDirection="column">
            <Text wrap="truncate-end">
              {active ? style.secondary('❯') : ' '}
              {' '.repeat(row.indent - 1)}
              {marks[row.check.status]} {active ? style.bold(row.check.message) : row.check.message}
              {row.check.detail ? style.dim(` (${row.check.detail})`) : ''}
            </Text>
            {active && open && (row.check.hint || row.check.help) ? (
              <Box marginLeft={row.indent + 2} flexDirection="column">
                {row.check.hint ? <Text wrap="truncate-end">{style.dim(row.check.hint)}</Text> : null}
                {row.check.help ? (
                  <Text>{style.dim(`Help: ${style.secondary(`cova docs ${row.check.help}`)} (h)`)}</Text>
                ) : null}
              </Box>
            ) : null}
          </Box>
        );
      })}
      <Box marginTop={1}>
        {running ? (
          <Loading text="Checking …" />
        ) : (
          <Text>
            {verdict.problems > 0
              ? style.red(`${symbols.fail} ${voice.problems(verdict.problems)}`)
              : style.green(`${symbols.ok} ${voice.nominal}`)}
            {verdict.warnings > 0
              ? style.yellow(
                  `  ${symbols.warn} ${verdict.warnings} warning${verdict.warnings === 1 ? '' : 's'}`,
                )
              : ''}
            {verdict.helpTopics.length > 0
              ? style.dim(`  Help: ${verdict.helpTopics.map((topic) => `cova docs ${topic}`).join(' · ')}`)
              : ''}
          </Text>
        )}
      </Box>
    </Box>
  );
}
