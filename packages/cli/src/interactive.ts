import path from 'node:path';

import { type EnvironmentDefinition } from '@comdirect-qa/cova-core';

import { runCheck } from './commands/check.js';
import { type AgentName, agentNames, agents, findCopilot, listPlans, runAgent } from './commands/agent.js';
import { codegen, debug, ui } from './commands/debug.js';
import { doctor } from './commands/doctor.js';
import { init } from './commands/init.js';
import { listSpecs, writeTagsCache } from './commands/completion.js';
import { printOverview, projectOverview, type ProjectOverview, tagCounts } from './commands/list.js';
import { newEnvironment } from './commands/newEnvironment.js';
import { newSpec } from './commands/newSpec.js';
import { docs, docTopics } from './commands/docs.js';
import { report, showTrace } from './commands/report.js';
import type { RunOptions, StageReport } from './commands/run.js';
import { CliError } from './output.js';
import { loadEnvironments, selectStages } from './project.js';
import { canUseDashboard, commandLine, exitCodeOf, type ProjectRun, runProjects } from './runProjects.js';
import { specKinds } from './templates.js';
import { confirmProduction, productionStages } from './ui/guard.js';
import { type Memory, readMemory, writeMemory } from './ui/memory.js';
import { formatPreview, previewRun } from './ui/preview.js';
import { answer, Cancelled, loadPrompts } from './ui/prompts.js';
import { banner, style, symbols, voice } from './ui/theme.js';
import { findWorkspace, type ProjectInfo, type ProjectSelection } from './workspace.js';

type Action =
  | 'repeat'
  | 'run'
  | 'browse'
  | 'debug'
  | 'report'
  | 'ui'
  | 'record'
  | 'list'
  | 'doctor'
  | 'new'
  | 'agent'
  | 'docs'
  | 'switch'
  | 'more'
  | 'exit';

/** What the menu remembers while it is open: the project and stage chosen last, so it asks only once. */
const session: { active: boolean; project?: ProjectInfo; stage?: string } = { active: false };

/** `cova` without arguments at a terminal: a short menu with guided wizards for everything the CLI does. */
export async function interactiveMenu(selection: ProjectSelection, version: string): Promise<number> {
  const p = await loadPrompts();
  console.log(banner(version));
  p.intro(style.bold(` ${voice.greeting} `));
  p.log.message(
    style.dim(`New here? Choose "More …" → "Read the docs", or run ${style.secondary('cova docs start')}.`) +
      '\n' +
      style.dim('Esc or Ctrl+C in a question brings you back here.'),
  );
  session.active = true;
  session.project = selection.projects.length === 1 ? selection.projects[0] : undefined;
  session.stage = undefined;

  let exitCode = 0;
  try {
    while (true) {
      const memory = readMemory();
      const last = lastRun(memory, selection);
      if (session.project || session.stage) {
        p.log.info(
          style.dim(
            [
              session.project ? `project ${style.bold(session.project.name)}` : '',
              session.stage ? `stage ${style.bold(session.stage)}` : '',
            ]
              .filter(Boolean)
              .join(' · '),
          ),
        );
      }
      let action: Action;
      try {
        action = await answer(
          await p.select<Action>({
            message: 'What do you want to do?',
            options: [
              ...(last
                ? [{ value: 'repeat' as const, label: 'Repeat the last run', hint: last.command }]
                : []),
              { value: 'run', label: 'Run tests', hint: 'project, stage – preview before it starts' },
              {
                value: 'browse',
                label: 'Pick tests',
                hint: 'browse, filter by title or tag, run a selection',
              },
              { value: 'debug', label: 'Debug a test', hint: 'headed browser + Playwright Inspector' },
              { value: 'report', label: 'Results & reports', hint: 'last runs, failures, traces, reports' },
              ...(session.project || session.stage
                ? [{ value: 'switch' as const, label: 'Switch project / stage' }]
                : []),
              {
                value: 'more',
                label: 'More …',
                hint: 'UI mode, record, list, check, create, AI agents, docs',
              },
              { value: 'exit', label: 'Exit' },
            ],
          }),
        );
        if (action === 'more') {
          action = await answer(
            await p.select<Action>({
              message: 'More',
              options: [
                { value: 'ui', label: 'Open UI mode', hint: 'watch, filter and time-travel through tests' },
                { value: 'record', label: 'Record selectors', hint: 'Playwright codegen on a stage' },
                { value: 'list', label: 'Show projects & tests' },
                { value: 'doctor', label: 'Check setup', hint: 'machine, stages, secrets' },
                { value: 'new', label: 'Create …', hint: 'project, stage or spec' },
                { value: 'agent', label: 'Ask an AI agent', hint: 'plan, write, heal, review, check' },
                { value: 'docs', label: 'Read the docs', hint: 'offline in your browser' },
                { value: 'exit', label: style.dim('← Back') },
              ],
            }),
          );
          if (action === 'exit') {
            continue;
          }
        }
      } catch (error) {
        if (error instanceof Cancelled) {
          break;
        }
        throw error;
      }

      if (action === 'exit') {
        break;
      }
      if (action === 'switch') {
        session.project = undefined;
        session.stage = undefined;
        continue;
      }
      try {
        exitCode =
          action === 'repeat' && last
            ? await startRun(last.projects, last.options, last.projects)
            : await actions[action as Exclude<Action, 'repeat' | 'switch' | 'more' | 'exit'>](
                scoped(selection),
              );
      } catch (error) {
        if (error instanceof Cancelled) {
          p.log.info(style.dim('Cancelled – back to the menu.'));
        } else if (error instanceof CliError) {
          p.log.error(error.message);
          exitCode = error.exitCode;
        } else {
          throw error;
        }
      }
      console.log('');
    }
  } finally {
    session.active = false;
  }

  p.outro(style.dim('Bye 👋'));
  return exitCode;
}

/** The selection with the project of this menu session, if one was chosen. */
function scoped(selection: ProjectSelection): ProjectSelection {
  return session.project && selection.projects.length !== 1
    ? { projects: [session.project], candidates: selection.candidates }
    : selection;
}

/** The last run, if its projects still exist. */
function lastRun(memory: Memory, selection: ProjectSelection) {
  const known = [...selection.projects, ...selection.candidates];
  const projects = (memory.projects ?? [])
    .map((name) => known.find((project) => project.name === name))
    .filter((project): project is ProjectInfo => project !== undefined);
  if (projects.length === 0 || projects.length !== memory.projects?.length) {
    return undefined;
  }
  const options: RunOptions = { env: memory.stage, browsers: memory.browsers, tags: memory.tags };
  return { projects, options, command: commandLine(memory.projects, options) };
}

/** The wizards of the menu, also used by commands called without their required arguments. */
export const actions: Record<
  Exclude<Action, 'repeat' | 'switch' | 'more' | 'exit'>,
  (selection: ProjectSelection) => Promise<number>
> = {
  run: runWizard,

  browse: (selection) => browseWizard(selection),

  async debug(selection) {
    const p = await loadPrompts();
    const [project] = await chooseProjects(selection, { multiple: false, message: 'Which project?' });
    const stage = await chooseStage(project!);
    const specs = listSpecs(project!.root);
    const target = await answer(
      await p.select({
        message: 'Which spec?',
        options: [{ value: '', label: 'All specs' }, ...specs.map((spec) => ({ value: spec, label: spec }))],
      }),
    );
    if (!(await guardProduction([project!], stage))) {
      return 0;
    }
    return debug(project!.root, { env: stage, target: target || undefined });
  },

  async ui(selection) {
    const [project] = await chooseProjects(selection, { multiple: false, message: 'Which project?' });
    const stage = await chooseStage(project!);
    if (!(await guardProduction([project!], stage))) {
      return 0;
    }
    return ui(project!.root, { env: stage });
  },

  async record(selection) {
    const p = await loadPrompts();
    const [project] = await chooseProjects(selection, { multiple: false, message: 'Which project?' });
    const stage = await chooseStage(project!);
    const page = await answer(
      await p.text({
        message: 'Page to start on (relative to the base URL)',
        placeholder: '/',
        defaultValue: '',
      }),
    );
    if (!(await guardProduction([project!], stage))) {
      return 0;
    }
    return codegen(project!.root, { env: stage, path: page });
  },

  report: (selection) => resultsWizard(selection),

  async agent(selection) {
    const p = await loadPrompts();
    const agent = await answer(
      await p.select<AgentName>({
        message: 'Which agent?',
        options: agentNames.map((name) => ({
          value: name,
          label: `${agents[name].title} ${style.dim(`(cova ai ${agents[name].shortcut})`)}`,
          hint: agents[name].hint,
        })),
      }),
    );
    if (agent === 'analyst') {
      const page = await answer(
        await p.text({
          message: agents.analyst.ask!,
          placeholder: 'https://…',
          validate: (value) => (value?.trim() ? undefined : 'Required'),
        }),
      );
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
          { value: 'stage', label: 'Stage', hint: 'environments/<name>.ts' },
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
      if (!(await confirmCreate(`project ${name} in ${path.relative(process.cwd(), dir) || '.'}`))) {
        return 0;
      }
      init({ dir, baseUrl, apiUrl: apiUrl || undefined });
      p.note('npm install\nnpx cova doctor', 'Next steps');
      return 0;
    }

    const [project] = await chooseProjects(selection, { multiple: false, message: 'In which project?' });
    if (what === 'stage') {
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
      if (!(await confirmCreate(`stage ${name} in ${project!.name}`))) {
        return 0;
      }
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

/** Project(s) → stage(s) → preview (browsers and tags only on request) → production check → run. */
async function runWizard(selection: ProjectSelection): Promise<number> {
  const p = await loadPrompts();
  const memory = readMemory();
  const projects = await chooseProjects(selection, {
    multiple: true,
    message: 'Which projects?',
    initial: memory.projects,
  });

  const overviews = await withSpinner(
    `Reading ${projects.length > 1 ? `${projects.length} projects` : projects[0]!.name}`,
    () => Promise.all(projects.map(projectOverview)),
  );
  overviews.forEach(cacheTags);

  const environments = uniqueBy(
    overviews.flatMap((overview) => overview.environments),
    (environment) => environment.name,
  );
  const stages = await chooseStages(environments, memory);
  const browsers = [...new Set(overviews.flatMap((overview) => overview.browsers))];
  const tags = tagCounts(overviews.flatMap((overview) => overview.catalog.tests));
  let chosenBrowsers = browsers.slice(0, 1);
  let chosenTags: string[] = [];

  while (true) {
    const options: RunOptions = {
      env: stages.join(','),
      browsers:
        chosenBrowsers.length > 0 && chosenBrowsers.length < browsers.length
          ? chosenBrowsers.join(',')
          : undefined,
      tags: chosenTags.length > 0 ? [chosenTags.join(',')] : undefined,
    };
    const rows = previewRun(overviews, options);
    const total = rows.reduce((sum, row) => sum + row.tests, 0);
    p.note(
      [
        ...formatPreview(rows, options),
        '',
        style.secondary(
          commandLine(
            projects.map((project) => project.name),
            options,
          ),
        ),
      ].join('\n'),
      'This run',
    );
    if (total === 0) {
      p.log.warn('No test matches – choose other stages, browsers or tags.');
    }
    const next = await answer(
      await p.select({
        message: total > 0 ? 'Start?' : 'What now?',
        options: [
          ...(total > 0 ? [{ value: 'start', label: `Start ${total} test${total === 1 ? '' : 's'}` }] : []),
          ...(browsers.length > 1 || tags.length > 0
            ? [{ value: 'filter', label: 'Choose browsers and tags first' }]
            : []),
          { value: 'cancel', label: 'Back to the menu' },
        ],
      }),
    );
    if (next === 'cancel') {
      return 0;
    }
    if (next === 'filter') {
      if (browsers.length > 1) {
        chosenBrowsers = await chooseBrowsers(browsers, chosenBrowsers);
      }
      if (tags.length > 0) {
        chosenTags = await answer(
          await p.multiselect({
            message: `Only tests with these tags? ${style.dim('(none selected = all tests)')}`,
            options: tags.map(([tag, count]) => ({ value: tag, label: tag, hint: `${count} tests` })),
            initialValues:
              chosenTags.length > 0
                ? chosenTags
                : (memory.tags ?? [])
                    .flatMap((tag) => tag.split(','))
                    .filter((tag) => tags.some(([known]) => known === tag)),
            required: false,
          }),
        );
      }
      continue;
    }
    return startRun(projects, options, projects);
  }
}

/**
 * Results of the last runs of the projects (all of the workspace when none is chosen): failed and flaky tests with
 * their error, and from there re-run the failures, open a trace, debug a test or open a report.
 */
export async function resultsWizard(selection: ProjectSelection): Promise<number> {
  const p = await loadPrompts();
  const projects = selection.projects.length > 0 ? selection.projects : selection.candidates;
  const { collectRuns, showResults } = await import('./tui/results/index.js');
  const runs = collectRuns(projects);
  if (runs.length === 0) {
    p.log.warn(`No results yet – run tests first (${style.secondary('cova run')}).`);
    return 0;
  }
  const action = await showResults(runs);
  if (!action) {
    throw new Cancelled();
  }
  const { project, stage } = action.run;
  switch (action.kind) {
    case 'rerun':
      return startRun([project], { env: stage, lastFailed: true }, [project]);
    case 'serenity':
      return report(project.root, { env: stage });
    case 'playwright':
      return report(project.root, { env: stage, playwright: true });
    case 'trace':
      p.log.info(style.dim('Opening the trace viewer – close it to return.'));
      return showTrace(project.root, action.trace);
    case 'debug':
      if (!(await guardProduction([project], stage))) {
        return 0;
      }
      return debug(project.root, { env: stage, target: action.test.location });
  }
}

/** Presets of the test browser from the command line (`cova browse -s int -b chromium --plain`). */
export interface BrowsePreset {
  stage?: string;
  browsers?: string;
  plain?: boolean;
}

/** Test browser: pick tests of one project by title, file or tag, then stage and browsers, then run them. */
export async function browseWizard(selection: ProjectSelection, preset: BrowsePreset = {}): Promise<number> {
  const p = await loadPrompts();
  const [project] = await chooseProjects(selection, { multiple: false, message: 'Tests of which project?' });
  const overview = await withSpinner(`Reading ${project!.name}`, () => projectOverview(project!));
  cacheTags(overview);
  const tests = overview.catalog.tests;
  if (tests.length === 0) {
    p.log.warn(`No tests found in ${project!.name}.`);
    return 0;
  }
  const { browseTests, locationArgs } = await import('./tui/browser/index.js');
  const chosen = await browseTests({ message: 'Which tests?', tests, tags: tagCounts(tests) });
  if (!chosen) {
    throw new Cancelled();
  }
  const stages = preset.stage
    ? preset.stage.split(',')
    : await chooseStages(overview.environments, readMemory());
  const browsers = preset.browsers
    ? preset.browsers.split(',')
    : overview.browsers.length > 1
      ? await chooseBrowsers(overview.browsers, overview.browsers.slice(0, 1))
      : overview.browsers;
  const options: RunOptions = {
    env: stages.join(','),
    browsers:
      browsers.length > 0 && browsers.length < overview.browsers.length ? browsers.join(',') : undefined,
    extraArgs: locationArgs(chosen, tests),
  };
  return startRun([project!], options, [project!], { plain: preset.plain });
}

async function chooseBrowsers(browsers: string[], initial: string[]): Promise<string[]> {
  const p = await loadPrompts();
  return answer(
    await p.multiselect({
      message: 'Which browsers?',
      options: browsers.map((browser) => ({ value: browser, label: browser })),
      initialValues: initial,
      required: true,
    }),
  );
}

/** The stages to run in: asked only if there is more than one, the ones of the menu session or last run first. */
async function chooseStages(environments: EnvironmentDefinition[], memory: Memory): Promise<string[]> {
  const p = await loadPrompts();
  const remembered = [session.stage, memory.stage]
    .flatMap((stage) => stage?.split(',') ?? [])
    .filter((stage) => environments.some((environment) => environment.name === stage));
  return environments.length === 1
    ? [environments[0]!.name]
    : await answer(
        await p.multiselect({
          message: 'Which stages?',
          options: environments.map((environment) => ({
            value: environment.name,
            label: environment.production
              ? `${environment.name} ${style.red('production')}`
              : environment.name,
            hint: [
              environment.description,
              environment.onlyTags?.length ? `only ${environment.onlyTags.join(', ')}` : '',
            ]
              .filter(Boolean)
              .join(' · '),
          })),
          initialValues: remembered.length > 0 ? [...new Set(remembered)] : [environments[0]!.name],
          required: true,
        }),
      );
}

/** Production check, run, remember, then: re-run failures, reports, AI help or back to the menu. */
async function startRun(
  projects: ProjectInfo[],
  options: RunOptions,
  reportProjects: ProjectInfo[],
  { plain = false }: { plain?: boolean } = {},
): Promise<number> {
  const p = await loadPrompts();
  if (
    !(await confirmProduction(
      await productionStages(
        projects.map((project) => project.root),
        options.env,
      ),
      { interactive: true },
    ))
  ) {
    return 0;
  }
  writeMemory({
    projects: projects.map((project) => project.name),
    stage: options.env,
    browsers: options.browsers,
    tags: options.tags,
  });
  session.stage = options.env;
  if (projects.length === 1) {
    session.project = projects[0];
  }

  const view = { dashboard: canUseDashboard(options, { interactive: true, plain }) };
  let runs: ProjectRun[] = await runProjects(projects, options, view);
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
          ...(failed ? [{ value: 'heal', label: 'Ask the AI healer why', hint: 'cova ai heal' }] : []),
          { value: 'menu', label: 'Back to the menu' },
        ],
      }),
    );
    if (next === 'menu') {
      return exitCodeOf(runs);
    }
    if (next === 'rerun') {
      runs = await runProjects(projects, { ...options, lastFailed: true }, view);
      continue;
    }
    const [project] =
      reportProjects.length > 1
        ? await chooseProjects(
            { projects: [], candidates: reportProjects },
            { multiple: false, message: next === 'heal' ? 'Which project?' : 'Report of which project?' },
          )
        : reportProjects;
    if (next === 'heal') {
      const print = findCopilot() === undefined;
      if (print) {
        p.log.warn('GitHub Copilot CLI not found – here is the prompt to paste into Copilot Chat instead.');
      }
      await runAgent('healer', { project, input: '' }, { print });
      continue;
    }
    await report(project!.root, { playwright: next === 'playwright', chooseStage: chooseStageReport });
  }
}

/** In the menu: asks before production. */
async function guardProduction(projects: ProjectInfo[], stage: string | undefined): Promise<boolean> {
  return confirmProduction(
    await productionStages(
      projects.map((project) => project.root),
      stage,
    ),
    {
      interactive: true,
    },
  );
}

async function confirmCreate(what: string): Promise<boolean> {
  const p = await loadPrompts();
  return answer(await p.confirm({ message: `Create ${what}?`, initialValue: true }));
}

/** Uses the selected projects, or asks for them; outside a terminal, fails with the list of projects. */
export async function chooseProjects(
  selection: ProjectSelection,
  {
    multiple,
    message,
    all = false,
    initial,
  }: { multiple: boolean; message: string; all?: boolean; initial?: string[] },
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
  const remembered = (initial ?? []).filter((name) => options.some((option) => option.value === name));
  const names = multiple
    ? await answer(
        await p.multiselect({
          message,
          options,
          initialValues: all ? options.map((option) => option.value) : remembered,
          required: true,
        }),
      )
    : [
        await answer(
          await p.select({
            message,
            options,
            initialValue: session.project?.name ?? remembered[0],
          }),
        ),
      ];
  const chosen = selection.candidates.filter((project) => names.includes(project.name));
  if (session.active && chosen.length === 1) {
    session.project = chosen[0];
  }
  return chosen;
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

/** One stage of a project: the stage of this menu session if the project has it, else asked. */
async function chooseStage(project: ProjectInfo): Promise<string> {
  const p = await loadPrompts();
  const environments: EnvironmentDefinition[] = await loadEnvironments(project.root);
  const sessionStage = session.stage?.split(',')[0];
  if (environments.length === 1) {
    return environments[0]!.name;
  }
  if (sessionStage && environments.some((environment) => environment.name === sessionStage)) {
    return selectStages(environments, sessionStage)[0]!.name;
  }
  const stage = await answer(
    await p.select({
      message: 'Which stage?',
      options: environments.map((environment) => ({
        value: environment.name,
        label: environment.production ? `${environment.name} ${style.red('production')}` : environment.name,
        hint: environment.description,
      })),
    }),
  );
  session.stage = stage;
  return stage;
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
