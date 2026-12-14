import path from 'node:path';

import { type EnvironmentDefinition } from '@comdirect-qa/cova-core';

import { runCheck } from './commands/check';
import { type AgentName, agentNames, agents, findCopilot, listPlans, runAgent } from './commands/agent';
import { codegen, debug, ui } from './commands/debug';
import { doctor } from './commands/doctor';
import { init } from './commands/init';
import { listSpecs, writeTagsCache } from './commands/completion';
import { printOverview, projectOverview, type ProjectOverview, tagCounts } from './commands/list';
import { newEnvironment } from './commands/newEnvironment';
import { newSpec } from './commands/newSpec';
import { docs, docTopics } from './commands/docs';
import { report } from './commands/report';
import type { StageReport } from './commands/run';
import { CliError } from './output';
import { loadEnvironments } from './project';
import { commandLine, exitCodeOf, runProjects } from './runProjects';
import { specKinds } from './templates';
import { answer, loadPrompts } from './ui/prompts';
import { banner, style, symbols, voice } from './ui/theme';
import { findWorkspace, type ProjectInfo, type ProjectSelection } from './workspace';

type Action =
  'run' | 'debug' | 'ui' | 'codegen' | 'report' | 'list' | 'doctor' | 'new' | 'agent' | 'docs' | 'exit';

/** `cova` without arguments at a terminal: a menu with guided wizards for everything the CLI does. */
export async function interactiveMenu(selection: ProjectSelection, version: string): Promise<number> {
  const p = await loadPrompts();
  console.log(banner(version));
  p.intro(style.bold(` ${voice.greeting} `));
  p.log.message(style.dim(`New here? Choose "Read the docs" or run ${style.secondary('cova docs start')}.`));

  let exitCode = 0;
  while (true) {
    const action = await answer(
      await p.select<Action>({
        message: 'Choose an action',
        options: [
          { value: 'run', label: 'Run tests', hint: 'project, stage, browsers, tags' },
          { value: 'debug', label: 'Debug a test', hint: 'headed browser + Playwright Inspector' },
          { value: 'ui', label: 'Open UI mode', hint: 'watch, filter and time-travel through tests' },
          { value: 'codegen', label: 'Record selectors', hint: 'Playwright codegen on a stage' },
          { value: 'report', label: 'Open a report', hint: 'Serenity/JS or Playwright' },
          { value: 'list', label: 'Show projects & tests' },
          { value: 'doctor', label: 'Check setup', hint: 'machine, stages, secrets' },
          { value: 'new', label: 'Create …', hint: 'project, stage or spec' },
          { value: 'agent', label: 'Ask an agent', hint: 'plan, write, heal, review – GitHub Copilot CLI' },
          { value: 'docs', label: 'Read the docs', hint: 'offline in your browser' },
          { value: 'exit', label: 'Exit' },
        ],
      }),
    );

    if (action === 'exit') {
      break;
    }
    try {
      exitCode = await actions[action](selection);
    } catch (error) {
      if (error instanceof CliError && error.exitCode !== 130) {
        p.log.error(error.message);
        exitCode = error.exitCode;
      } else {
        throw error;
      }
    }
    console.log('');
  }

  p.outro(style.dim('Bye 👋'));
  return exitCode;
}

/** The wizards of the menu, also used by commands called without their required arguments. */
export const actions: Record<Exclude<Action, 'exit'>, (selection: ProjectSelection) => Promise<number>> = {
  run: runWizard,

  async debug(selection) {
    const p = await loadPrompts();
    const [project] = await chooseProjects(selection, { multiple: false, message: 'Which project?' });
    const environment = await chooseEnvironment(project!);
    const specs = listSpecs(project!.root);
    const target = await answer(
      await p.select({
        message: 'Which spec?',
        options: [{ value: '', label: 'All specs' }, ...specs.map((spec) => ({ value: spec, label: spec }))],
      }),
    );
    return debug(project!.root, { env: environment, target: target || undefined });
  },

  async ui(selection) {
    const [project] = await chooseProjects(selection, { multiple: false, message: 'Which project?' });
    const environment = await chooseEnvironment(project!);
    return ui(project!.root, { env: environment });
  },

  async codegen(selection) {
    const p = await loadPrompts();
    const [project] = await chooseProjects(selection, { multiple: false, message: 'Which project?' });
    const environment = await chooseEnvironment(project!);
    const page = await answer(
      await p.text({
        message: 'Page to start on (relative to the base URL)',
        placeholder: '/',
        defaultValue: '',
      }),
    );
    return codegen(project!.root, { env: environment, path: page });
  },

  async report(selection) {
    const p = await loadPrompts();
    const [project] = await chooseProjects(selection, {
      multiple: false,
      message: 'Report of which project?',
    });
    const kind = await answer(
      await p.select({
        message: 'Which report?',
        options: [
          { value: 'serenity', label: 'Serenity/JS', hint: 'living documentation, history, trends' },
          { value: 'playwright', label: 'Playwright', hint: 'traces, screenshots, videos' },
        ],
      }),
    );
    return report(project!.root, { playwright: kind === 'playwright', chooseStage: chooseStageReport });
  },

  async agent(selection) {
    const p = await loadPrompts();
    const agent = await answer(
      await p.select<AgentName>({
        message: 'Which agent?',
        options: agentNames.map((name) => ({
          value: name,
          label: `${agents[name].title} ${style.dim(`(${agents[name].id})`)}`,
          hint: agents[name].hint,
        })),
      }),
    );
    if (agent === 'analyst') {
      const page = await answer(await p.text({ message: agents.analyst.ask!, placeholder: 'https://…' }));
      return runCheck(page, { interactive: true, print: findCopilot() === undefined });
    }
    const [project] =
      agent === 'reviewer' && selection.projects.length !== 1
        ? [undefined]
        : await chooseProjects(selection, { multiple: false, message: 'Which project?' });

    let input = '';
    if (agent === 'healer' && project) {
      const specs = listSpecs(project.root);
      input = await answer(
        await p.select({
          message: 'Which test fails?',
          options: [
            { value: '', label: 'The failures of the last run' },
            ...specs.map((spec) => ({ value: spec, label: spec })),
          ],
        }),
      );
    } else if (agent === 'generator' && project) {
      const plans = listPlans(project.root);
      input =
        plans.length > 0
          ? await answer(
              await p.select({
                message: 'Which test plan?',
                options: [
                  ...plans.map((plan) => ({ value: plan, label: plan })),
                  { value: '', label: 'None – I describe the test in the chat' },
                ],
              }),
            )
          : '';
    } else if (agents[agent].ask) {
      input = await answer(await p.text({ message: agents[agent].ask!, defaultValue: '' }));
    }
    // without Copilot CLI: the prompt to paste into Copilot Chat or any other chat
    const print = findCopilot() === undefined;
    if (print) {
      p.log.warn('GitHub Copilot CLI not found – here is the prompt to paste into Copilot Chat instead.');
    }
    return runAgent(agent, { project, input }, { print });
  },

  async docs() {
    const p = await loadPrompts();
    const topic = await answer(
      await p.select({
        message: 'Which topic?',
        options: Object.entries(docTopics).map(([value, { title }]) => ({
          value,
          label: title,
          hint: `cova docs ${value}`,
        })),
      }),
    );
    return docs(topic);
  },

  async list(selection) {
    const projects = await chooseProjects(selection, {
      multiple: true,
      message: 'Which projects?',
      all: true,
    });
    const overviews = await withSpinner('Reading tests', () => Promise.all(projects.map(projectOverview)));
    console.log('');
    for (const overview of overviews) {
      cacheTags(overview);
      printOverview(overview);
    }
    return 0;
  },

  async doctor(selection) {
    const [project] = await chooseProjects(selection, { multiple: false, message: 'Check which project?' });
    console.log('');
    const result = await doctor(project!.root, undefined, { setup: true });
    return result.problems > 0 ? 1 : 0;
  },

  async new(selection) {
    const p = await loadPrompts();
    const what = await answer(
      await p.select({
        message: 'Create what?',
        options: [
          { value: 'spec', label: 'Spec', hint: 'a new test file from a template' },
          { value: 'env', label: 'Stage / environment', hint: 'environments/<name>.ts' },
          { value: 'project', label: 'Project', hint: 'tests for another application' },
        ],
      }),
    );

    if (what === 'project') {
      const workspace = findWorkspace(process.cwd());
      const name = await answer(
        await p.text({
          message: 'Project folder name',
          placeholder: 'onlinebanking',
          validate: required(/^[a-z0-9][a-z0-9-]*$/, 'lowercase letters, digits and dashes'),
        }),
      );
      const baseUrl = await answer(
        await p.text({
          message: 'Base URL of the application',
          placeholder: 'https://app.example.com/',
          validate: url,
        }),
      );
      const apiUrl = await answer(
        await p.text({
          message: 'API URL (optional)',
          placeholder: 'leave empty if none',
          validate: optional(url),
        }),
      );
      const dir = path.join(workspace?.root ?? process.cwd(), 'projects', name);
      init({ dir, baseUrl, apiUrl: apiUrl || undefined });
      p.note('npm install\nnpx cova doctor', 'Next steps');
      return 0;
    }

    const [project] = await chooseProjects(selection, { multiple: false, message: 'In which project?' });
    if (what === 'env') {
      const name = await answer(
        await p.text({
          message: 'Name of the stage',
          placeholder: 'abn',
          validate: required(/^[a-z0-9][a-z0-9-]*$/, 'lowercase letters, digits and dashes'),
        }),
      );
      const baseUrl = await answer(
        await p.text({ message: 'Base URL', placeholder: `https://app.${name}.example.com/`, validate: url }),
      );
      const apiUrl = await answer(await p.text({ message: 'API URL (optional)', validate: optional(url) }));
      const withDatabase = await answer(
        await p.confirm({ message: 'Does it use an Oracle database?', initialValue: false }),
      );
      newEnvironment(project!.root, { name, baseUrl, apiUrl: apiUrl || undefined, withDatabase });
      return 0;
    }

    const kind = await answer(
      await p.select({
        message: 'Kind of spec',
        options: specKinds.map((specKind) => ({
          value: specKind,
          label: specKind,
          hint: specHints[specKind],
        })),
      }),
    );
    const name = await answer(
      await p.text({
        message: 'Name of the spec',
        placeholder: 'checkout',
        validate: required(/^[a-z0-9][a-z0-9-_]*$/i, 'letters, digits, dashes, underscores'),
      }),
    );
    newSpec(project!.root, kind, name);
    return 0;
  },
};

const specHints: Record<string, string> = {
  web: 'browser test',
  api: 'REST API test',
  hybrid: 'API + browser',
  db: 'Oracle database',
  a11y: 'accessibility check',
};

async function runWizard(selection: ProjectSelection): Promise<number> {
  const p = await loadPrompts();
  const projects = await chooseProjects(selection, { multiple: true, message: 'Which projects?' });

  const overviews = await withSpinner(
    `Reading ${projects.length > 1 ? `${projects.length} projects` : projects[0]!.name}`,
    () => Promise.all(projects.map(projectOverview)),
  );
  overviews.forEach(cacheTags);

  const environments = uniqueBy(
    overviews.flatMap((overview) => overview.environments),
    (environment) => environment.name,
  );
  const stages = await answer(
    await p.multiselect({
      message: 'Which stages?',
      options: environments.map((environment) => ({
        value: environment.name,
        label: environment.name,
        hint: [
          environment.description,
          environment.onlyTags.length ? `only ${environment.onlyTags.join(', ')}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
      })),
      initialValues: [environments[0]!.name],
      required: true,
    }),
  );

  const production = environments.filter(
    (environment) => stages.includes(environment.name) && environment.onlyTags.length > 0,
  );
  if (production.length > 0) {
    p.log.warn(
      `${production.map((environment) => style.bold(environment.name)).join(', ')} only runs tests tagged ${style.bold(production[0]!.onlyTags.join(' or '))}.`,
    );
    if (
      !(await answer(await p.confirm({ message: 'Run against these stages anyway?', initialValue: false })))
    ) {
      return 0;
    }
  }

  const browsers = [...new Set(overviews.flatMap((overview) => overview.browsers))];
  const chosenBrowsers =
    browsers.length > 1
      ? await answer(
          await p.multiselect({
            message: 'Which browsers?',
            options: browsers.map((browser) => ({ value: browser, label: browser })),
            initialValues: browsers.slice(0, 1),
            required: true,
          }),
        )
      : browsers;

  const tags = tagCounts(overviews.flatMap((overview) => overview.catalog.tests));
  const chosenTags =
    tags.length > 0
      ? await answer(
          await p.multiselect({
            message: `Only tests with these tags? ${style.dim('(none selected = all tests)')}`,
            options: tags.map(([tag, count]) => ({ value: tag, label: tag, hint: `${count} tests` })),
            required: false,
          }),
        )
      : [];

  const options = {
    env: stages.join(','),
    browsers:
      chosenBrowsers.length > 0 && chosenBrowsers.length < browsers.length
        ? chosenBrowsers.join(',')
        : undefined,
    tags: chosenTags.length > 0 ? [chosenTags.join(',')] : undefined,
  };
  p.note(
    style.secondary(
      commandLine(
        projects.map((project) => project.name),
        options,
      ),
    ),
    'Same run from the command line',
  );

  if (!(await answer(await p.confirm({ message: 'Start?', initialValue: true })))) {
    return 0;
  }

  let runs = await runProjects(projects, options);
  while (true) {
    const failed = runs.some((projectRun) => projectRun.exitCode !== 0);
    const next = await answer(
      await p.select({
        message: failed
          ? style.red('Some tests failed. What next?')
          : style.green(`${symbols.ok} All green. What next?`),
        options: [
          ...(failed ? [{ value: 'rerun', label: 'Re-run the failed tests' }] : []),
          { value: 'serenity', label: 'Open the Serenity/JS report' },
          { value: 'playwright', label: 'Open the Playwright report', hint: 'traces' },
          { value: 'menu', label: 'Back to the menu' },
        ],
      }),
    );
    if (next === 'menu') {
      return exitCodeOf(runs);
    }
    if (next === 'rerun') {
      runs = await runProjects(projects, { ...options, lastFailed: true });
      continue;
    }
    const [project] =
      runs.length > 1
        ? await chooseProjects(
            { projects: [], candidates: projects },
            { multiple: false, message: 'Report of which project?' },
          )
        : projects;
    await report(project!.root, { playwright: next === 'playwright', chooseStage: chooseStageReport });
  }
}

/** Uses the selected projects, or asks for them; outside a terminal, fails with the list of projects. */
export async function chooseProjects(
  selection: ProjectSelection,
  { multiple, message, all = false }: { multiple: boolean; message: string; all?: boolean },
): Promise<ProjectInfo[]> {
  if (selection.projects.length > 0) {
    return multiple ? selection.projects : selection.projects.slice(0, 1);
  }
  if (selection.candidates.length === 1) {
    return selection.candidates;
  }
  const p = await loadPrompts();
  const options = selection.candidates.map((project) => ({
    value: project.name,
    label: project.name,
    hint: project.description,
  }));
  const names = multiple
    ? await answer(
        await p.multiselect({
          message,
          options,
          initialValues: all ? options.map((option) => option.value) : [],
          required: true,
        }),
      )
    : [await answer(await p.select({ message, options }))];
  return selection.candidates.filter((project) => names.includes(project.name));
}

/** Asks which stage's report to open, most recent first. */
export async function chooseStageReport(reports: StageReport[]): Promise<StageReport> {
  const p = await loadPrompts();
  const stage = await answer(
    await p.select({
      message: 'Report of which stage?',
      options: reports.map((candidate) => ({
        value: candidate.stage,
        label: candidate.stage,
        hint: `last run ${new Date(candidate.modified).toLocaleString()}`,
      })),
    }),
  );
  return reports.find((candidate) => candidate.stage === stage)!;
}

async function chooseEnvironment(project: ProjectInfo): Promise<string> {
  const p = await loadPrompts();
  const environments: EnvironmentDefinition[] = await loadEnvironments(project.root);
  if (environments.length === 1) {
    return environments[0]!.name;
  }
  return answer(
    await p.select({
      message: 'Which stage?',
      options: environments.map((environment) => ({
        value: environment.name,
        label: environment.name,
        hint: environment.description,
      })),
    }),
  );
}

async function withSpinner<T>(message: string, work: () => Promise<T>): Promise<T> {
  const p = await loadPrompts();
  const spinner = p.spinner();
  spinner.start(`${message} …`);
  try {
    const result = await work();
    spinner.stop(message);
    return result;
  } catch (error) {
    spinner.error(`${message} failed`);
    throw error;
  }
}

function cacheTags(overview: ProjectOverview): void {
  writeTagsCache(
    overview.project.root,
    tagCounts(overview.catalog.tests).map(([tag]) => tag),
  );
}

function uniqueBy<T>(items: T[], key: (item: T) => string): T[] {
  const seen = new Map<string, T>();
  for (const item of items) {
    if (!seen.has(key(item))) {
      seen.set(key(item), item);
    }
  }
  return [...seen.values()];
}

const required = (pattern: RegExp, hint: string) => (value: string | undefined) =>
  !value ? 'Required' : pattern.test(value) ? undefined : `Use ${hint}`;

const url = (value: string | undefined) => {
  try {
    const parsed = new URL(value ?? '');
    return ['http:', 'https:'].includes(parsed.protocol) ? undefined : 'Must start with http:// or https://';
  } catch {
    return 'Enter an absolute URL, e.g. https://app.example.com/';
  }
};

const optional =
  (validate: (value: string | undefined) => string | undefined) => (value: string | undefined) =>
    value ? validate(value) : undefined;
