import path from 'node:path';

import { copilotSdkState } from '@comdirect-qa/cova-engine/ai/copilotSdk.js';
import { runCheck } from '@comdirect-qa/cova-engine/commands/check.js';
import {
  type AgentName,
  agentGroups,
  agentsByGroup,
  agents,
  findCopilot,
  listPlans,
  nextSteps,
  runAgent,
  runAgentSession,
} from '@comdirect-qa/cova-engine/commands/agent.js';
import { init } from '@comdirect-qa/cova-engine/commands/init.js';
import { listSpecs } from '@comdirect-qa/cova-engine/commands/completion.js';
import { newEnvironment } from '@comdirect-qa/cova-engine/commands/newEnvironment.js';
import { newSpec } from '@comdirect-qa/cova-engine/commands/newSpec.js';
import { report } from '@comdirect-qa/cova-engine/commands/report.js';
import type { RunOptions, StageReport } from '@comdirect-qa/cova-engine/commands/run.js';
import { exitCodeOf, type ProjectRun, runProjects } from '@comdirect-qa/cova-engine/runProjects.js';
import { specKinds } from '@comdirect-qa/cova-engine/templates.js';
import { confirmProduction, productionStages } from '@comdirect-qa/cova-engine/ui/guard.js';
import { writeMemory } from '@comdirect-qa/cova-engine/ui/memory.js';
import { answer, loadPrompts } from '@comdirect-qa/cova-engine/ui/prompts.js';
import { style, symbols } from '@comdirect-qa/cova-engine/ui/theme.js';
import { optional, required, url } from '@comdirect-qa/cova-engine/ui/validators.js';
import {
  findWorkspace,
  type ProjectInfo,
  type ProjectSelection,
} from '@comdirect-qa/cova-engine/workspace.js';

/** The guided wizards of `cova ai` and `cova new` called at a terminal without their arguments. */
type WizardAction = 'agent' | 'new';

/** The wizards, used by commands called without their required arguments. */
export const actions: Record<WizardAction, (selection: ProjectSelection) => Promise<number>> = {
  async agent(selection) {
    const p = await loadPrompts();
    const agent = await answer(
      await p.select<AgentName>({
        message: 'Which agent?',
        // test analysis first, then automation – the group in front of the hint
        options: agentsByGroup.map((name) => ({
          value: name,
          label: `${agents[name].title} ${style.dim(`(cova ai ${agents[name].shortcut})`)}`,
          hint: `${agentGroups[agents[name].group].title} · ${agents[name].hint}`,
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
    // without the Copilot SDK: the prompt to paste into Copilot Chat or any other chat
    const print = copilotSdkState() !== 'ready';
    if (print) {
      p.log.warn(
        'The GitHub Copilot SDK is not ready (see "cova doctor --setup") – here is the prompt to paste into Copilot Chat instead.',
      );
      return runAgent(agent, { project, input }, { print });
    }
    return agentWithNextSteps(agent, project, input);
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
          placeholder: 'test',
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

/**
 * Runs an agent inside cova, then offers what fits the files it changed (report → plan, plan → write, specs → run)
 * – so the tester stays in the flow instead of finding the next command.
 */
async function agentWithNextSteps(
  agent: AgentName,
  project: ProjectInfo | undefined,
  input: string,
): Promise<number> {
  const p = await loadPrompts();
  let current: { agent: AgentName; input: string } | undefined = { agent, input };
  let exitCode = 0;
  while (current) {
    const outcome = await runAgentSession(current.agent, { project, input: current.input });
    exitCode = outcome.exitCode;
    const steps = nextSteps(current.agent, outcome.changedFiles, project);
    current = undefined;
    if (steps.length === 0) {
      break;
    }
    const choice = await answer(
      await p.select({
        message: 'What next?',
        options: [
          ...steps.map((step, index) => ({
            value: index,
            label: step.label,
            hint: 'agent' in step ? `cova ai ${agents[step.agent].shortcut}` : 'cova run',
          })),
          { value: -1, label: 'Back to the menu' },
        ],
      }),
    );
    const step = steps[choice];
    if (!step) {
      break;
    }
    if ('agent' in step) {
      current = { agent: step.agent, input: step.input };
    } else if (project) {
      return startRun([project], { extraArgs: step.run }, [project]);
    }
  }
  return exitCode;
}

/** Production check, run, remember, then: re-run failures, reports, AI help or back to the menu. */
async function startRun(
  projects: ProjectInfo[],
  options: RunOptions,
  reportProjects: ProjectInfo[],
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

  let runs: ProjectRun[] = await runProjects(projects, options);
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
      runs = await runProjects(projects, { ...options, lastFailed: true });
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
      const print = copilotSdkState() !== 'ready';
      if (print) {
        p.log.warn(
          'The GitHub Copilot SDK is not ready (see "cova doctor --setup") – here is the prompt to paste into Copilot Chat instead.',
        );
      }
      await runAgent('healer', { project, input: '' }, { print });
      continue;
    }
    await report(project!.root, { playwright: next === 'playwright', chooseStage: chooseStageReport });
  }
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
    label: project.title ?? project.name,
    hint: project.title ? project.name : project.description,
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
            initialValue: remembered[0],
          }),
        ),
      ];
  const chosen = selection.candidates.filter((project) => names.includes(project.name));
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
