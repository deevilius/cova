import { Box, Text } from 'ink';
import { useState } from 'react';

import { type TestCase, tagCounts } from '../../../commands/list.js';
import { style } from '../../../ui/theme.js';
import { TestBrowser } from '../../browser/TestBrowser.js';
import { locationArgs } from '../../browser/model.js';
import { useApi, useAppState, useContentSize, useHints, useScreenState } from '../context.js';
import { type Field, Form, listValue, type Values } from '../form/Form.js';
import { useOverviews } from './Run.js';
import {
  initialStage,
  Loading,
  Panel,
  plural,
  projectChoices,
  stageChoices,
  Title,
  useProjects,
} from './common.js';

/** Pick tests: one project's tests by title, file or tag, then stage and browsers, then run them. */
export function Browse() {
  const api = useApi();
  const { projects, scoped } = useProjects();
  const stage = useAppState((state) => state.scope.stage);
  const { height } = useContentSize();
  const [picked, setPicked] = useScreenState<string | undefined>('browse.project', undefined);
  const project =
    scoped ?? (projects.length === 1 ? projects[0] : projects.find((candidate) => candidate.name === picked));
  const [chooser, setChooser] = useState<Values>({ project: projects[0]?.name ?? '' });
  const [chosen, setChosen] = useState<TestCase[]>();
  const [run, setRun] = useState<Values>({});
  // a new browser after Esc, so it starts empty
  const [generation, setGeneration] = useState(0);
  const { overviews, loading, error } = useOverviews(project ? [project] : []);
  const overview = overviews[0];

  useHints(
    !project
      ? '↑↓ choose · type to filter · Enter show tests'
      : chosen
        ? 'Tab field · ←→ move · Space choose · Enter run · Esc back to the tests'
        : 'type to filter · ↑↓ move · Space select · Tab all shown · Enter next',
  );

  if (!project) {
    const fields: Field[] = [
      { kind: 'list', name: 'project', label: 'Project', options: projectChoices(projects) },
    ];
    return (
      <Box flexDirection="column">
        <Title title="Pick tests" subtitle="which project?" />
        <Form
          fields={fields}
          values={chooser}
          onChange={setChooser}
          onSubmit={(values) => setPicked(String(values.project))}
          submitLabel="Show its tests"
        />
      </Box>
    );
  }
  if (error) {
    return (
      <Box flexDirection="column">
        <Title title="Pick tests" subtitle={project.name} />
        <Panel title="Could not read the tests" lines={error.split('\n').slice(0, 10)} color="red" />
      </Box>
    );
  }
  if (!overview || loading.length > 0) {
    return (
      <Box flexDirection="column">
        <Title title="Pick tests" subtitle={project.name} />
        <Loading text={`Reading the tests of ${project.name} …`} />
      </Box>
    );
  }
  const tests = overview.catalog.tests;
  if (tests.length === 0) {
    return (
      <Box flexDirection="column">
        <Title title="Pick tests" subtitle={project.name} />
        <Text>{style.yellow(`No tests found in ${project.name}.`)}</Text>
      </Box>
    );
  }

  if (!chosen) {
    return (
      <Box flexDirection="column">
        <TestBrowser
          key={generation}
          message={`Pick tests of ${project.name}`}
          tests={tests}
          tags={tagCounts(tests)}
          visibleRows={Math.max(3, height - 8)}
          onDone={(result) => {
            if (result) {
              setChosen(result.value);
              setRun({
                stage: initialStage(overview.environments, stage) ?? '',
                browsers: overview.browsers.slice(0, 1),
              });
            } else {
              setGeneration(generation + 1);
              api.focusMenu();
            }
          }}
        />
      </Box>
    );
  }

  const fields: Field[] = [
    { kind: 'choice', name: 'stage', label: 'Stage', options: stageChoices(overview.environments) },
    ...(overview.browsers.length > 1
      ? [
          {
            kind: 'choice' as const,
            name: 'browsers',
            label: 'Browsers',
            options: overview.browsers.map((browser) => ({ value: browser })),
            multiple: true,
            required: true,
          },
        ]
      : []),
  ];
  const start = async (values: Values) => {
    const browsers = listValue(values.browsers);
    const env = String(values.stage);
    if (!(await api.guardProduction([project], env))) {
      return;
    }
    api.startRun([project], {
      env,
      browsers:
        browsers.length > 0 && browsers.length < overview.browsers.length ? browsers.join(',') : undefined,
      extraArgs: locationArgs(chosen, tests),
    });
  };

  return (
    <Box flexDirection="column">
      <Title title="Pick tests" subtitle={`${plural(chosen.length, 'test')} of ${project.name} chosen`} />
      <Form
        fields={fields}
        values={run}
        onChange={setRun}
        onSubmit={(values) => void start(values)}
        onEscape={() => setChosen(undefined)}
        submitLabel={`Run ${plural(chosen.length, 'test')}`}
      />
      <Box marginTop={1} flexDirection="column">
        {chosen.slice(0, Math.max(1, height - 10)).map((test) => (
          <Text key={`${test.file}:${test.line}`} wrap="truncate-end">
            {style.dim(`${test.file}:${test.line}`)} {test.title}
          </Text>
        ))}
      </Box>
    </Box>
  );
}
