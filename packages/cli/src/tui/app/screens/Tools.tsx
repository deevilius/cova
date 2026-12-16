import { Box, Text } from 'ink';

import { listSpecs } from '../../../commands/completion.js';
import { codegen, debug, ui } from '../../../commands/debug.js';
import { style } from '../../../ui/theme.js';
import type { ProjectInfo } from '../../../workspace.js';
import { useApi, useAppState, useHints, useScreenState } from '../context.js';
import { type Field, Form, textValue, type Values } from '../form/Form.js';
import {
  initialStage,
  Panel,
  projectChoices,
  stageChoices,
  Title,
  useProjects,
  useStages,
} from './common.js';

/** What a tool does with the project, stage and its own fields. */
interface Tool {
  key: string;
  title: string;
  subtitle: string;
  submit: string;
  fields: (project: ProjectInfo) => Field[];
  start: (
    project: ProjectInfo,
    stage: string,
    values: Values,
  ) => { label: string; work: () => Promise<number> };
}

/** A project, a stage and the tool's own fields; the tool takes over the terminal and comes back here. */
function ToolScreen({ tool }: { tool: Tool }) {
  const api = useApi();
  const { projects, scoped } = useProjects();
  const scope = useAppState((state) => state.scope);
  const [values, setValues] = useScreenState<Values>(`${tool.key}.values`, () => ({
    project: scoped?.name ?? projects[0]?.name ?? '',
  }));
  const project =
    projects.find((candidate) => candidate.name === textValue(values.project)) ?? scoped ?? projects[0];
  const { environments, error } = useStages(project);
  useHints('Tab/↑↓ field · ←→ choose · Enter start');

  if (!project) {
    return <Text>{style.yellow('No COVA project in this folder.')}</Text>;
  }
  // the stage of the session, when the project has it – the form then does not ask
  const sessionStage = environments?.some((environment) => environment.name === scope.stage)
    ? scope.stage
    : undefined;
  const stage =
    sessionStage ??
    (environments?.some((environment) => environment.name === values.stage) === true
      ? String(values.stage)
      : initialStage(environments, scope.stage));
  const shown: Values = { ...values, project: project.name, ...(stage ? { stage } : {}) };
  const fields: Field[] = [
    ...(projects.length > 1
      ? [{ kind: 'choice' as const, name: 'project', label: 'Project', options: projectChoices(projects) }]
      : []),
    ...(sessionStage
      ? []
      : [
          {
            kind: 'choice' as const,
            name: 'stage',
            label: 'Stage',
            options: stageChoices(environments ?? []),
          },
        ]),
    ...tool.fields(project),
  ];

  const start = async (submitted: Values) => {
    const chosenStage = sessionStage ?? String(submitted.stage);
    if (!(await api.guardProduction([project], chosenStage))) {
      return;
    }
    const { label, work } = tool.start(project, chosenStage, submitted);
    await api.terminal(label, work);
  };

  return (
    <Box flexDirection="column">
      <Title
        title={tool.title}
        subtitle={sessionStage ? `${tool.subtitle} · stage ${sessionStage} (S changes it)` : tool.subtitle}
      />
      {error ? (
        <Panel title="Could not read the stages" lines={error.split('\n').slice(0, 6)} color="red" />
      ) : null}
      <Form
        fields={fields}
        values={shown}
        onChange={setValues}
        onSubmit={(submitted) => void start(submitted)}
        submitLabel={tool.submit}
        disabled={environments ? undefined : error ? 'The stages could not be read.' : 'Reading the stages …'}
      />
    </Box>
  );
}

const debugTool: Tool = {
  key: 'debug',
  title: 'Debug a test',
  subtitle: 'headed browser + Playwright Inspector – step through, pick locators',
  submit: 'Start debugging',
  fields: (project) => [
    {
      kind: 'list',
      name: 'spec',
      label: 'Spec',
      rows: 8,
      options: [
        { value: '', label: 'All specs' },
        ...listSpecs(project.root).map((spec) => ({ value: spec })),
      ],
    },
  ],
  start: (project, stage, values) => ({
    label: `Debugging ${textValue(values.spec) || project.name} in ${stage} – close the Inspector to come back`,
    work: () => debug(project.root, { env: stage, target: textValue(values.spec) || undefined }),
  }),
};

const uiTool: Tool = {
  key: 'ui',
  title: 'UI mode',
  subtitle: 'watch, filter and time-travel through tests in Playwright UI mode',
  submit: 'Open UI mode',
  fields: () => [],
  start: (project, stage) => ({
    label: `Playwright UI mode of ${project.name} in ${stage} – close it to come back`,
    work: () => ui(project.root, { env: stage }),
  }),
};

const recordTool: Tool = {
  key: 'record',
  title: 'Record selectors',
  subtitle: 'Playwright codegen: click through the page, copy the locators',
  submit: 'Start recording',
  fields: () => [
    { kind: 'text', name: 'page', label: 'Start page', placeholder: '/ (relative to the base URL)' },
  ],
  start: (project, stage, values) => ({
    label: `Recording on ${project.name} · ${stage} – close the browser to come back`,
    work: () => codegen(project.root, { env: stage, path: textValue(values.page) }),
  }),
};

export const Debug = () => <ToolScreen tool={debugTool} />;
export const UiMode = () => <ToolScreen tool={uiTool} />;
export const Record = () => <ToolScreen tool={recordTool} />;
