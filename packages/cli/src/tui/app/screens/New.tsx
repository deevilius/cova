import path from 'node:path';

import { Box } from 'ink';
import { useState } from 'react';

import { init } from '../../../commands/init.js';
import { newEnvironment } from '../../../commands/newEnvironment.js';
import { newSpec } from '../../../commands/newSpec.js';
import { specKinds } from '../../../templates.js';
import { style } from '../../../ui/theme.js';
import { NAME, optional, required, SPEC_NAME, url } from '../../../ui/validators.js';
import { findWorkspace, type ProjectInfo } from '../../../workspace.js';
import { useApi, useHints, useScreenState } from '../context.js';
import { type Field, Form, textValue, type Values } from '../form/Form.js';
import { Panel, projectChoices, Title, useProjects } from './common.js';

const specHints: Record<string, string> = {
  web: 'browser test',
  api: 'REST API test',
  hybrid: 'API + browser',
  db: 'Oracle database',
  a11y: 'accessibility check',
};

/** Fields of what is created: a spec, a stage or a project. */
export function createFields(what: string, projects: ProjectInfo[]): Field[] {
  const project: Field[] =
    projects.length > 1
      ? [{ kind: 'choice', name: 'project', label: 'Project', options: projectChoices(projects) }]
      : [];
  const kind: Field = {
    kind: 'choice',
    name: 'what',
    label: 'Create',
    options: [
      { value: 'spec', hint: 'a new test file from a template' },
      { value: 'stage', hint: 'environments/<name>.ts of a project' },
      { value: 'project', hint: 'tests for another application' },
    ],
  };
  if (what === 'project') {
    return [
      kind,
      {
        kind: 'text',
        name: 'name',
        label: 'Folder name',
        placeholder: 'onlinebanking',
        validate: required(NAME, 'lowercase letters, digits and dashes'),
      },
      {
        kind: 'text',
        name: 'baseUrl',
        label: 'Base URL',
        placeholder: 'https://app.example.com/',
        validate: url,
      },
      { kind: 'text', name: 'apiUrl', label: 'API URL', placeholder: 'optional', validate: optional(url) },
    ];
  }
  if (what === 'stage') {
    return [
      kind,
      ...project,
      {
        kind: 'text',
        name: 'name',
        label: 'Stage name',
        placeholder: 'test',
        validate: required(NAME, 'lowercase letters, digits and dashes'),
      },
      {
        kind: 'text',
        name: 'baseUrl',
        label: 'Base URL',
        placeholder: 'https://app.test.example.com/',
        validate: url,
      },
      { kind: 'text', name: 'apiUrl', label: 'API URL', placeholder: 'optional', validate: optional(url) },
      {
        kind: 'choice',
        name: 'database',
        label: 'Oracle DB',
        options: [{ value: 'no' }, { value: 'yes', hint: 'the stage uses an Oracle database' }],
      },
    ];
  }
  return [
    kind,
    ...project,
    {
      kind: 'choice',
      name: 'kind',
      label: 'Kind',
      options: specKinds.map((value) => ({ value, hint: specHints[value] })),
    },
    {
      kind: 'text',
      name: 'name',
      label: 'Spec name',
      placeholder: 'checkout',
      validate: required(SPEC_NAME, 'letters, digits, dashes, underscores'),
    },
  ];
}

/** Create a spec, a stage or a project from a template. */
export function New() {
  const api = useApi();
  const { projects, scoped } = useProjects();
  const [values, setValues] = useScreenState<Values>('new.values', () => ({
    what: 'spec',
    project: scoped?.name ?? projects[0]?.name ?? '',
    kind: 'web',
    database: 'no',
  }));
  const [result, setResult] = useState<{ title: string; lines: string[]; failed: boolean }>();
  const what = textValue(values.what) || 'spec';
  const fields = createFields(what, projects);
  useHints('Tab/↑↓ field · ←→ choose · type text · Enter create');

  const create = async (submitted: Values) => {
    const name = textValue(submitted.name);
    const project =
      projects.find((candidate) => candidate.name === textValue(submitted.project)) ?? scoped ?? projects[0];
    const apiUrl = textValue(submitted.apiUrl) || undefined;
    let description: string;
    let work: () => unknown;
    if (what === 'project') {
      const workspace = findWorkspace(process.cwd());
      const dir = path.join(workspace?.root ?? process.cwd(), 'projects', name);
      description = `project ${name} in ${path.relative(process.cwd(), dir) || '.'}`;
      work = () => init({ dir, baseUrl: textValue(submitted.baseUrl), apiUrl });
    } else if (!project) {
      api.toast('No project to create it in.', 'error');
      return;
    } else if (what === 'stage') {
      description = `stage ${name} in ${project.name}`;
      work = () =>
        newEnvironment(project.root, {
          name,
          baseUrl: textValue(submitted.baseUrl),
          apiUrl,
          withDatabase: submitted.database === 'yes',
        });
    } else {
      description = `${textValue(submitted.kind)} spec ${name} in ${project.name}`;
      work = () => newSpec(project.root, textValue(submitted.kind), name);
    }
    if (!(await api.confirm({ title: 'Create', message: `Create ${description}?` }))) {
      return;
    }
    const { lines, error } = await api.capture(async () => work());
    setResult({
      title: error ? `Could not create ${description}` : `Created ${description}`,
      lines: [
        ...lines.filter((line) => line.trim() !== ''),
        ...(error ? [style.red(error)] : []),
        ...(!error && what === 'project'
          ? ['', style.bold('Next steps'), 'npm install', 'npx cova doctor']
          : []),
      ],
      failed: Boolean(error),
    });
  };

  return (
    <Box flexDirection="column">
      <Title title="Create" subtitle="a spec, a stage or a project from a template" />
      <Form
        fields={fields}
        values={values}
        onChange={(next) => {
          setValues(next);
          setResult(undefined);
        }}
        onSubmit={(submitted) => void create(submitted)}
        submitLabel={`Create ${what}`}
      />
      {result ? (
        <Box marginTop={1}>
          <Panel title={result.title} lines={result.lines} color={result.failed ? 'red' : 'green'} />
        </Box>
      ) : null}
    </Box>
  );
}
