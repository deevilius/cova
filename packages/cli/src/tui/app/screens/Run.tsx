import { Box, Text } from 'ink';
import { useEffect, useMemo, useState } from 'react';

import { type ProjectOverview, tagCounts } from '../../../commands/list.js';
import type { RunOptions } from '../../../commands/run.js';
import { ownStages } from '../../../project.js';
import { commandLine } from '../../../runProjects.js';
import { readMemory, writeMemory } from '../../../ui/memory.js';
import { formatPreview, type PreviewRow, previewRun } from '../../../ui/preview.js';
import { style } from '../../../ui/theme.js';
import type { ProjectInfo } from '../../../workspace.js';
import { useApi, useAppState, useContentSize, useHints, useScreenState } from '../context.js';
import { type Field, Form, listValue, type Values } from '../form/Form.js';
import { Loading, Panel, plural, projectChoices, stageChoices, Title, useProjects } from './common.js';

const TAGS_SHOWN = 12;

/** The options of a run from the form values (all browsers or no tag = no filter). */
export function runOptions(values: Values, browsers: string[]): RunOptions {
  const stages = listValue(values.stages);
  const chosenBrowsers = listValue(values.browsers);
  const tags = listValue(values.tags);
  return {
    env: stages.length > 0 ? stages.join(',') : undefined,
    browsers:
      chosenBrowsers.length > 0 && chosenBrowsers.length < browsers.length
        ? chosenBrowsers.join(',')
        : undefined,
    tags: tags.length > 0 ? [tags.join(',')] : undefined,
  };
}

function initialValues(projects: ProjectInfo[], scope: { project?: string; stage?: string }): Values {
  const memory = readMemory();
  const known = (name: string) => projects.some((project) => project.name === name);
  const chosen = scope.project
    ? [scope.project]
    : projects.length === 1
      ? [projects[0]!.name]
      : (memory.projects ?? []).filter(known);
  return {
    projects: chosen,
    stages: (scope.stage ?? memory.stage)?.split(',') ?? [],
    browsers: memory.browsers?.split(',') ?? [],
    tags: (memory.tags ?? []).flatMap((tag) => tag.split(',')),
  };
}

/**
 * What a run of several projects does when their stages differ: each project runs the chosen stages it has (the
 * live run does the same), projects with none of them are left out – one command line per group of stages.
 */
export function planRun(
  overviews: ProjectOverview[],
  options: RunOptions,
): { preview: PreviewRow[]; skipped: string[]; commands: string[]; error?: string } {
  try {
    const fits = overviews.map((overview) => ({
      overview,
      ...ownStages(overview.environments, options.env),
    }));
    const groups = new Map<string | undefined, string[]>();
    for (const fit of fits.filter((candidate) => !candidate.none)) {
      groups.set(fit.env, [...(groups.get(fit.env) ?? []), fit.overview.project.name]);
    }
    return {
      preview: fits.flatMap((fit) =>
        fit.none ? [] : previewRun([fit.overview], { ...options, env: fit.env }),
      ),
      skipped: fits.filter((fit) => fit.none).map((fit) => fit.overview.project.name),
      commands: [...groups].map(([env, names]) => commandLine(names, { ...options, env })),
    };
  } catch (error) {
    return {
      preview: [],
      skipped: [],
      commands: [],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Reads the test lists of the projects (once per session) – it takes a few seconds per project. */
export function useOverviews(projects: ProjectInfo[]): {
  overviews: ProjectOverview[];
  loading: string[];
  error?: string;
} {
  const api = useApi();
  const known = useAppState((state) => state.overviews);
  const [error, setError] = useState<string>();
  const missing = projects.filter((project) => !known[project.name]);
  const key = missing.map((project) => project.name).join(',');
  useEffect(() => {
    if (!key) {
      return;
    }
    setError(undefined);
    Promise.all(missing.map((project) => api.overview(project))).catch((problem: unknown) =>
      setError(problem instanceof Error ? problem.message : String(problem)),
    );
  }, [key]);
  return {
    overviews: projects.flatMap((project) => (known[project.name] ? [known[project.name]!] : [])),
    loading: error ? [] : missing.map((project) => project.name),
    error,
  };
}

/** Run tests: projects, stages, browsers and tags in one form, with a live preview of what will run. */
export function Run() {
  const api = useApi();
  const { projects } = useProjects();
  const scope = useAppState((state) => state.scope);
  const { width } = useContentSize();
  const [values, setValues] = useScreenState<Values>('run.values', () => initialValues(projects, scope));
  // the header pickers change the form
  useEffect(() => {
    setValues((current) => ({
      ...current,
      ...(scope.project ? { projects: [scope.project] } : {}),
      ...(scope.stage ? { stages: scope.stage.split(',') } : {}),
    }));
  }, [scope.project, scope.stage]);

  const chosen = projects.filter((project) => listValue(values.projects).includes(project.name));
  const { overviews, loading, error } = useOverviews(chosen);
  useHints('Tab/↑↓ field · ←→ move · Space choose · a all · Enter start');

  const environments = useMemo(
    () => [
      ...new Map(
        overviews
          .flatMap((overview) => overview.environments)
          .map((environment) => [environment.name, environment]),
      ).values(),
    ],
    [overviews],
  );
  // the stage of the session, when the project has it – the form then does not ask
  const sessionStage = environments.some((environment) => environment.name === scope.stage)
    ? scope.stage
    : undefined;
  const browsers = [...new Set(overviews.flatMap((overview) => overview.browsers))];
  const tags = tagCounts(overviews.flatMap((overview) => overview.catalog.tests));

  // keep only what the chosen projects have; nothing chosen: the first stage and browser
  useEffect(() => {
    if (loading.length > 0 || overviews.length === 0) {
      return;
    }
    const keep = (value: string[], known: string[], fallback: string[]) => {
      const kept = value.filter((candidate) => known.includes(candidate));
      return kept.length > 0 ? kept : fallback;
    };
    const stages = keep(
      listValue(values.stages),
      environments.map((environment) => environment.name),
      environments.slice(0, 1).map((environment) => environment.name),
    );
    const chosenBrowsers = keep(listValue(values.browsers), browsers, browsers.slice(0, 1));
    const chosenTags = listValue(values.tags).filter((tag) => tags.some(([known]) => known === tag));
    if (
      stages.join() !== listValue(values.stages).join() ||
      chosenBrowsers.join() !== listValue(values.browsers).join() ||
      chosenTags.join() !== listValue(values.tags).join()
    ) {
      setValues({ ...values, stages, browsers: chosenBrowsers, tags: chosenTags });
    }
  });

  const fields: Field[] = [
    ...(projects.length > 1
      ? [
          {
            kind: 'choice' as const,
            name: 'projects',
            label: 'Projects',
            options: projectChoices(projects),
            multiple: true,
            required: true,
          },
        ]
      : []),
    ...(sessionStage
      ? []
      : [
          {
            kind: 'choice' as const,
            name: 'stages',
            label: 'Stages',
            options: stageChoices(environments).map((choice) => {
              const owners = overviews.filter((overview) =>
                overview.environments.some((environment) => environment.name === choice.value),
              );
              return overviews.length > 1 && owners.length < overviews.length
                ? {
                    ...choice,
                    hint: [`only ${owners.map((overview) => overview.project.name).join(', ')}`, choice.hint]
                      .filter(Boolean)
                      .join(' · '),
                  }
                : choice;
            }),
            multiple: true,
            required: true,
          },
        ]),
    {
      kind: 'choice',
      name: 'browsers',
      label: 'Browsers',
      options: browsers.map((browser) => ({ value: browser })),
      multiple: true,
      hint: browsers.length === 0 ? 'API tests only' : undefined,
    },
    {
      kind: 'choice',
      name: 'tags',
      label: 'Tags',
      options: tags
        .slice(0, TAGS_SHOWN)
        .map(([tag, count]) => ({ value: tag, hint: `${plural(count, 'test')} – none chosen: all tests` })),
      multiple: true,
    },
  ];

  const options = runOptions(values, browsers);
  const plan = planRun(overviews, options);
  const total = plan.preview.reduce((sum, row) => sum + row.tests, 0);

  const start = async () => {
    if (!(await api.guardProduction(chosen, options.env))) {
      api.toast('Nothing started.', 'info');
      return;
    }
    writeMemory({
      projects: chosen.map((project) => project.name),
      stage: options.env,
      browsers: options.browsers,
      tags: options.tags,
    });
    api.startRun(chosen, options);
  };

  const disabled =
    chosen.length === 0
      ? 'Choose at least one project (Space).'
      : loading.length > 0
        ? 'Reading the tests …'
        : error || plan.error
          ? 'The tests could not be read.'
          : total === 0
            ? 'No test matches – choose other stages, browsers or tags.'
            : undefined;

  const aside = (
    <Box flexDirection="column" width={Math.min(48, Math.floor(width * 0.45))}>
      {loading.length > 0 ? <Loading text={`Reading tests of ${loading.join(', ')} …`} /> : null}
      {error ? (
        <Panel title="Could not read the tests" lines={error.split('\n').slice(0, 8)} color="red" />
      ) : null}
      {plan.error ? (
        <Panel title="Could not plan the run" lines={plan.error.split('\n').slice(0, 8)} color="red" />
      ) : null}
      {loading.length === 0 && !error && !plan.error && overviews.length > 0 ? (
        <Panel
          title={`This run · ${plural(total, 'test')}`}
          lines={[
            ...formatPreview(plan.preview, options),
            ...plan.skipped.map((name) => style.yellow(`${name} left out – none of these stages`)),
            '',
            ...plan.commands.map((command) => style.secondary(command)),
          ]}
          wrap
        />
      ) : null}
    </Box>
  );

  return (
    <Box flexDirection="column">
      <Title
        title="Run tests"
        subtitle={
          sessionStage
            ? `stage ${sessionStage} (S changes it) · check the preview, Enter starts`
            : 'choose, check the preview, Enter starts'
        }
      />
      <Form
        fields={fields}
        values={values}
        onChange={setValues}
        onSubmit={() => void start()}
        submitLabel={`Start ${plural(total, 'test')}`}
        disabled={disabled}
        aside={aside}
      />
      {projects.length === 0 ? <Text>{style.yellow('No COVA project in this folder.')}</Text> : null}
    </Box>
  );
}
