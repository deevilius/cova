import type { EnvironmentDefinition } from '@comdirect-qa/cova-core';
import { Box, Text } from 'ink';
import { useEffect, useState } from 'react';

import { loadEnvironments } from '../../../project.js';
import { style, themedColor } from '../../../ui/theme.js';
import type { ProjectInfo } from '../../../workspace.js';
import { useApi, useAppState } from '../context.js';
import type { Choice } from '../form/model.js';
import * as model from '../model.js';

/** The title of a screen: shown in the top line of the frame around it, so it takes no row of the screen. */
export function Title({ title, subtitle }: { title: string; subtitle?: string }) {
  const { store } = useApi();
  useEffect(() => {
    store.set((state) => model.setFrame(state, { title, subtitle }));
  }, [store, title, subtitle]);
  return null;
}

/** A message box: errors, results, next steps. */
export function Panel({
  title,
  lines,
  color = 'gray',
  height,
  wrap = false,
}: {
  title?: string;
  lines: string[];
  color?: string;
  height?: number;
  /** Long lines wrap instead of being cut off. */
  wrap?: boolean;
}) {
  const shown =
    height !== undefined && lines.length > height
      ? [...lines.slice(0, height - 1), style.dim(`… ${lines.length - height + 1} more lines`)]
      : lines;
  return (
    <Box flexDirection="column" borderStyle="round" borderColor={themedColor(color)} paddingX={1}>
      {title ? <Text>{style.bold(title)}</Text> : null}
      {shown.map((line, index) => (
        <Text key={index} wrap={wrap ? 'wrap' : 'truncate-end'}>
          {line}
        </Text>
      ))}
    </Box>
  );
}

/** The project of the session – as a list, so screens made for several projects work with it. */
export function useProjects(): { projects: ProjectInfo[]; scoped?: ProjectInfo } {
  const state = useAppState((current) => current);
  return { projects: model.sessionProjects(state), scoped: model.scopedProject(state) };
}

export const projectChoices = (projects: ProjectInfo[]): Choice[] =>
  projects.map((project) => ({ value: project.name, label: project.name, hint: project.description }));

/** Stages as options, production in red. */
export const stageChoices = (environments: EnvironmentDefinition[]): Choice[] =>
  environments.map((environment) => ({
    value: environment.name,
    label: environment.production ? `${environment.name} ⚠` : environment.name,
    danger: environment.production,
    hint: [
      environment.production ? 'production' : '',
      environment.description,
      environment.onlyTags?.length ? `only ${environment.onlyTags.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' · '),
  }));

/** The stages of a project, read when the project changes. */
export function useStages(project: ProjectInfo | undefined): {
  environments?: EnvironmentDefinition[];
  error?: string;
} {
  const [result, setResult] = useState<{
    root?: string;
    environments?: EnvironmentDefinition[];
    error?: string;
  }>({});
  useEffect(() => {
    if (!project) {
      return;
    }
    let cancelled = false;
    loadEnvironments(project.root).then(
      (environments) => !cancelled && setResult({ root: project.root, environments }),
      (error: unknown) =>
        !cancelled &&
        setResult({ root: project.root, error: error instanceof Error ? error.message : String(error) }),
    );
    return () => {
      cancelled = true;
    };
  }, [project?.root]);
  return result.root === project?.root ? result : {};
}

/** The stage to start with: the session's stage if the project has it, else the first one. */
export function initialStage(
  environments: EnvironmentDefinition[] | undefined,
  stage: string | undefined,
): string | undefined {
  const first = stage?.split(',')[0];
  return environments?.some((environment) => environment.name === first) ? first : environments?.[0]?.name;
}

/** Text while something loads. */
export function Loading({ text }: { text: string }) {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setFrame((current) => current + 1), 100);
    return () => clearInterval(timer);
  }, []);
  const spinner = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];
  return <Text>{`${style.accent(spinner[frame % spinner.length]!)} ${text}`}</Text>;
}

export const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;
