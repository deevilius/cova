import { Box, Text } from 'ink';
import { useState } from 'react';

import {
  type AgentName,
  agentNames,
  agents,
  findCopilot,
  listPlans,
  runAgent,
} from '../../../commands/agent.js';
import { runCheck } from '../../../commands/check.js';
import { listSpecs } from '../../../commands/completion.js';
import { style } from '../../../ui/theme.js';
import { url } from '../../../ui/validators.js';
import type { ProjectInfo } from '../../../workspace.js';
import { useApi, useContentSize, useHints, useScreenInput, useScreenState } from '../context.js';
import { type Field, Form, textValue, type Values } from '../form/Form.js';
import { Panel, projectChoices, Title, useProjects } from './common.js';

/** The fields of an agent: its project and what it needs to know (spec, plan, page, user story). */
export function agentFields(
  agent: AgentName,
  projects: ProjectInfo[],
  project: ProjectInfo | undefined,
): Field[] {
  const agentField: Field = {
    kind: 'list',
    name: 'agent',
    label: 'Agent',
    rows: agentNames.length,
    options: agentNames.map((name) => ({
      value: name,
      label: agents[name].title,
      hint: `${agents[name].hint} · cova ai ${agents[name].shortcut}`,
    })),
  };
  if (agent === 'analyst') {
    return [
      agentField,
      {
        kind: 'text',
        name: 'page',
        label: 'Page',
        placeholder: 'https://… or page id',
        validate: (value) =>
          !value?.trim() ? 'Required' : /^\d+$/.test(value.trim()) ? undefined : url(value),
      },
    ];
  }
  const projectField: Field[] =
    projects.length > 1
      ? [
          {
            kind: 'choice',
            name: 'project',
            label: 'Project',
            options: [
              ...(agent === 'reviewer' ? [{ value: '', label: 'whole repository' }] : []),
              ...projectChoices(projects),
            ],
          },
        ]
      : [];
  if (agent === 'healer' && project) {
    return [
      agentField,
      ...projectField,
      {
        kind: 'list',
        name: 'spec',
        label: 'Failing',
        rows: 6,
        options: [
          { value: '', label: 'the failures of the last run' },
          ...listSpecs(project.root).map((spec) => ({ value: spec })),
        ],
      },
    ];
  }
  if (agent === 'generator' && project) {
    const plans = listPlans(project.root);
    return [
      agentField,
      ...projectField,
      plans.length > 0
        ? {
            kind: 'list',
            name: 'plan',
            label: 'Plan',
            rows: 6,
            options: [
              ...plans.map((plan) => ({ value: plan })),
              { value: '', label: 'none – I describe the test in the chat' },
            ],
          }
        : { kind: 'text', name: 'text', label: 'Test', placeholder: agents.generator.ask },
    ];
  }
  return [
    agentField,
    ...projectField,
    ...(agents[agent].ask
      ? [{ kind: 'text' as const, name: 'text', label: 'Input', placeholder: agents[agent].ask }]
      : []),
  ];
}

/** AI agents: choose one and what it should work on; Copilot CLI takes over the terminal, or you get the prompt. */
export function Agent() {
  const api = useApi();
  const { projects, scoped } = useProjects();
  const { height } = useContentSize();
  const [values, setValues] = useScreenState<Values>('agent.values', () => ({
    agent: 'planner',
    project: scoped?.name ?? projects[0]?.name ?? '',
  }));
  const [prompt, setPrompt] = useState<{ lines: string[]; error?: string }>();
  const [scroll, setScroll] = useState(0);
  const agent = (agentNames.find((name) => name === values.agent) ?? 'planner') as AgentName;
  const project =
    agent === 'reviewer' && projects.length > 1 && !textValue(values.project)
      ? undefined
      : (projects.find((candidate) => candidate.name === textValue(values.project)) ?? scoped ?? projects[0]);
  const fields = agentFields(agent, projects, project);
  const copilot = findCopilot();
  useHints(prompt ? '↑↓ scroll the prompt · Esc back to the form' : 'Tab/↑↓ field · ←→ choose · Enter start');

  const start = async (submitted: Values) => {
    const input = textValue(submitted.spec ?? submitted.plan ?? submitted.text ?? '');
    if (agent === 'analyst') {
      const page = textValue(submitted.page).trim();
      if (copilot) {
        await api.terminal(`Checking ${page} with Copilot CLI`, () => runCheck(page, { interactive: true }));
      } else {
        setPrompt(await api.capture(() => runCheck(page, { print: true })));
      }
      return;
    }
    if (copilot) {
      await api.terminal(`${agents[agent].title} – GitHub Copilot CLI (exit with /exit)`, () =>
        runAgent(agent, { project, input }),
      );
    } else {
      setPrompt(await api.capture(() => runAgent(agent, { project, input }, { print: true })));
    }
    setScroll(0);
  };

  useScreenInput(
    (_input, key) => {
      if (key.escape) {
        setPrompt(undefined);
      } else if (key.upArrow || key.pageUp) {
        setScroll(Math.max(0, scroll - (key.pageUp ? height - 6 : 1)));
      } else if (key.downArrow || key.pageDown) {
        setScroll(scroll + (key.pageDown ? height - 6 : 1));
      } else {
        return false;
      }
      return true;
    },
    { active: Boolean(prompt) },
  );

  if (prompt) {
    const lines = prompt.error ? [style.red(prompt.error)] : prompt.lines;
    const rows = Math.max(3, height - 6);
    const top = Math.min(scroll, Math.max(0, lines.length - rows));
    return (
      <Box flexDirection="column">
        <Title
          title="Prompt for Copilot Chat"
          subtitle="GitHub Copilot CLI not found – paste this into Copilot Chat (agent mode)"
        />
        <Panel lines={lines.slice(top, top + rows)} color={prompt.error ? 'red' : 'cyan'} />
        <Text>
          {style.dim(
            `Copy it from the terminal, or run ${style.secondary(`cova ai ${agents[agent].shortcut} --print | clip`)}.`,
          )}
        </Text>
      </Box>
    );
  }

  return (
    <Box flexDirection="column">
      <Title
        title="AI agents"
        subtitle={
          copilot
            ? 'GitHub Copilot CLI takes over the terminal'
            : 'without Copilot CLI: you get the prompt for Copilot Chat'
        }
      />
      <Form
        fields={fields}
        values={values}
        onChange={setValues}
        onSubmit={(submitted) => void start(submitted)}
        submitLabel={copilot ? `Start ${agents[agent].title.toLowerCase()}` : 'Show the prompt'}
      />
    </Box>
  );
}
