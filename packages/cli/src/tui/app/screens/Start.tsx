import { Box, Text } from 'ink';
import { useEffect, useState } from 'react';

import { writeMemory } from '../../../ui/memory.js';
import { banner, style } from '../../../ui/theme.js';
import type { ProjectInfo } from '../../../workspace.js';
import { useApi, useAppState, useContentSize } from '../context.js';
import * as model from '../model.js';
import { ConfirmDialog, PickList } from '../overlays.js';
import { refreshLastRun } from '../runs.js';
import { initialStage, Loading, stageChoices, useStages } from './common.js';

/**
 * The start screen: which project, then which stage – the whole session works in them. Opened when the app
 * starts and by "Switch project"; started inside a project folder, it only asks for the stage, and a project with
 * one stage needs no question at all.
 */
export function Start() {
  const api = useApi();
  const { width, height } = useContentSize();
  const state = useAppState((current) => current);
  const back = state.route.id === 'start' ? state.route.back : undefined;
  const projects = model.allProjects(state);
  const fixed = model.fixedProject(state.selection);
  const [project, setProject] = useState<ProjectInfo | undefined>(() => (back ? undefined : fixed));
  const [production, setProduction] = useState<string>();
  const { environments, error } = useStages(project);
  const rows = Math.max(3, height - 12);

  const finish = (chosen: ProjectInfo, stage: string | undefined) => {
    writeMemory({ session: { project: chosen.name, stage } });
    api.store.set((current) => model.startSession(current, chosen.name, stage));
    refreshLastRun(api.store);
  };

  // nothing to choose: a project without stages, or with only one
  useEffect(() => {
    if (!project) {
      return;
    }
    if (error) {
      api.toast(`Could not read the stages of ${project.name}: ${error.split('\n')[0]}`, 'error');
      finish(project, undefined);
    } else if (environments && environments.length <= 1) {
      finish(project, environments[0]?.name);
    }
  }, [project, environments, error]);

  const remembered = project?.name === state.scope.project ? state.scope.stage : undefined;
  const logo = height >= 30 ? banner(api.version).split('\n').filter(Boolean) : [];

  const step = (() => {
    if (!project) {
      return (
        <PickList
          title="Which project do you test?"
          rows={rows}
          initial={state.scope.project}
          options={projects.map((candidate) => ({
            value: candidate.name,
            label: candidate.name,
            hint: candidate.description,
          }))}
          onPick={(name) => setProject(projects.find((candidate) => candidate.name === name))}
          onClose={() => (back ? api.store.set((current) => model.navigate(current, back)) : undefined)}
        />
      );
    }
    if (production) {
      return (
        <ConfirmDialog
          request={{
            title: 'Production',
            danger: true,
            message: `${style.bold(production)} is a production stage: real customers, real data. Only tests allowed there will run.`,
            expect: production,
            resolve: () => undefined,
          }}
          onAnswer={(yes) => {
            setProduction(undefined);
            if (yes) {
              finish(project, production);
            }
          }}
        />
      );
    }
    if (!environments || environments.length <= 1) {
      return <Loading text={`Reading the stages of ${project.name} …`} />;
    }
    return (
      <PickList
        title={`Which stage of ${project.name}?`}
        rows={rows}
        initial={initialStage(environments, remembered)}
        options={stageChoices(environments)}
        onPick={(stage) => {
          if (environments.find((environment) => environment.name === stage)?.production) {
            setProduction(stage);
          } else {
            finish(project, stage);
          }
        }}
        onClose={() => setProject(undefined)}
      />
    );
  })();

  return (
    <Box flexDirection="column" alignItems="center" width={width}>
      {/* the logo is centred as one block – centring each line on its own would shift them against each other */}
      <Box flexDirection="column" alignItems="flex-start" marginBottom={logo.length > 0 ? 1 : 0}>
        {logo.map((line, index) => (
          <Text key={index}>{line}</Text>
        ))}
      </Box>
      <Text>{style.bold('Choose what you test – cova then shows only this project and stage.')}</Text>
      <Text>{style.dim('You can switch any time with P in the menu.')}</Text>
      <Box marginTop={1} width={Math.min(72, width)} flexDirection="column">
        {step}
      </Box>
    </Box>
  );
}
