import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import path from 'node:path';

import { agentByName, agentNames, agents, agentsByGroup } from '../commands/agent.js';
import { debugInvocation } from '../commands/debug.js';
import { doctorItems, doctorVerdict } from '../commands/doctor.js';
import { projectEnvironments } from '../commands/env.js';
import { init } from '../commands/init.js';
import { projectOverview, type ProjectOverview, tagCounts } from '../commands/list.js';
import { newEnvironment } from '../commands/newEnvironment.js';
import { newSpec } from '../commands/newSpec.js';
import { startReport } from '../commands/report.js';
import { resolvePlaywrightCli, type RunOptions, spawnPlaywright } from '../commands/run.js';
import { loadEnvironments } from '../project.js';
import { commandLine, runProjectsMonitored } from '../runProjects.js';
import { collectRuns } from '../model/results.js';
import { historyOf, readHistory } from '../ui/history.js';
import { readMemory, writeMemory } from '../ui/memory.js';
import { previewRun } from '../ui/preview.js';
import { findWorkspace, type ProjectInfo, type Workspace } from '../workspace.js';
import type { OverviewInfo, StudioServices } from './api.js';
import { type ChatBackend, ChatManager } from './chat.js';
import { HttpError, optionalString, requiredString } from './http.js';
import { parseCreateRequest, parseRunRequest, parseTracePath, type RunRequest } from './requests.js';
import { qualityServices } from './quality.js';
import { TaskRunner } from './tasks.js';

/** The options of `cova run` for a run request. */
export function runOptionsOf(request: RunRequest): RunOptions {
  return {
    env: request.stage,
    ...(request.browsers.length ? { browsers: request.browsers.join(',') } : {}),
    ...(request.tags.length ? { tags: request.tags } : {}),
    ...(request.excludeTags.length ? { excludeTags: request.excludeTags } : {}),
    ...(request.lastFailed ? { lastFailed: true } : {}),
    ...(request.target || request.targets
      ? { extraArgs: [...(request.target ? [request.target] : []), ...(request.targets ?? [])] }
      : {}),
  };
}

/** The tests of a project for the browser: Playwright's list plus browsers and tag counts. */
export function overviewInfo(overview: ProjectOverview): OverviewInfo {
  return {
    project: overview.project.name,
    root: overview.project.root,
    browsers: overview.browsers,
    tags: tagCounts(overview.catalog.tests).map(([tag, count]) => ({ tag, count })),
    tests: overview.catalog.tests,
  };
}

/**
 * The services on top of a real workspace, reusing the modules of the CLI: runs go through `runProjectsMonitored`
 * (like `cova run`), checks through `doctorItems`, reports through `startReport`. `publish` sends live events to
 * the open pages.
 */
export function workspaceServices(
  initial: Workspace,
  version: string,
  publish: (type: string, data: unknown) => void = () => {},
  chatBackend?: ChatBackend,
): StudioServices {
  const root = initial.root;
  // re-read on every call, so a project created from the app shows up at once
  const workspace = () => findWorkspace(root) ?? initial;
  const find = (name: string): ProjectInfo => {
    const project = workspace().projects.find((candidate) => candidate.name === name);
    if (!project) {
      throw new HttpError(404, `Unknown project "${name}".`);
    }
    return project;
  };
  const tasks = new TaskRunner(publish);
  const chat = new ChatManager(root, version, publish, chatBackend);
  const overviews = new Map<string, Promise<ProjectOverview>>();
  const children = new Set<ChildProcess>();
  const track = (child: ChildProcess) => {
    children.add(child);
    child.on('exit', () => children.delete(child));
    return child;
  };

  const overviewOf = (project: ProjectInfo, refresh = false) => {
    if (refresh || !overviews.has(project.name)) {
      const loading = projectOverview(project);
      loading.catch(() => overviews.delete(project.name));
      overviews.set(project.name, loading);
    }
    return overviews.get(project.name)!;
  };

  return {
    quality: qualityServices({ root, workspace, find }),
    session: async () => {
      const current = workspace();
      const memory = readMemory(root);
      return {
        version,
        workspace: path.basename(current.root),
        root: current.root,
        projects: current.projects.map(({ name, description }) => ({
          name,
          ...(description ? { description } : {}),
        })),
        last: {
          ...memory.session,
          ...(memory.browsers ? { browsers: memory.browsers } : {}),
          ...(memory.tags ? { tags: memory.tags } : {}),
        },
      };
    },

    stages: async (name) => {
      const project = workspace().projects.find((candidate) => candidate.name === name);
      return project ? projectEnvironments(project) : undefined;
    },

    results: async () => {
      const history = readHistory(root);
      return collectRuns(workspace().projects).map((run) => ({
        project: run.project.name,
        stage: run.stage,
        finished: run.finished,
        summary: run.summary,
        reports: run.reports,
        history: historyOf(history, run.project.name, run.stage),
      }));
    },

    overview: async (name, refresh) => overviewInfo(await overviewOf(find(name), refresh)),

    preview: async (name, query) => {
      const overview = await overviewOf(find(name));
      return previewRun([overview], { env: query.stage, browsers: query.browsers, tags: query.tags });
    },

    doctor: async (name, stage, setup) => {
      const items = [];
      for await (const item of doctorItems(find(name).root, stage, { setup })) {
        items.push(item);
      }
      const { problems, warnings } = doctorVerdict(items);
      return { items, problems, warnings };
    },

    task: () => tasks.snapshot(),

    startRun: async (name, body) => {
      const project = find(name);
      const request = parseRunRequest(body, name, await loadEnvironments(project.root));
      const options = runOptionsOf(request);
      writeMemory(
        {
          projects: [name],
          stage: request.stage,
          browsers: options.browsers,
          tags: options.tags,
          session: { project: name, stage: request.stage },
        },
        root,
      );
      return tasks.start(
        {
          kind: 'run',
          title: `Run ${name} · ${request.stage}${request.target ? ` · ${request.target}` : request.targets ? ` · ${request.targets.length} specs` : ''}`,
          project: name,
          stage: request.stage,
          command: commandLine([name], options),
        },
        async (board, signal) => {
          const { runs } = await runProjectsMonitored([project], options, board, signal);
          return runs.reduce((worst, run) => Math.max(worst, run.exitCode), 0);
        },
      );
    },

    startDebug: async (name, body) => {
      const project = find(name);
      const request = parseRunRequest(body, name, await loadEnvironments(project.root));
      const { args, env } = debugInvocation({
        env: request.stage,
        browsers: request.browsers[0],
        target: request.target,
        tags: request.tags,
      });
      return tasks.start(
        {
          kind: 'debug',
          title: `Debug ${request.target ?? name} · ${request.stage}`,
          project: name,
          stage: request.stage,
          command: `cova debug ${request.target ?? ''} -p ${name} -s ${request.stage}`.replace(/\s+/g, ' '),
        },
        async (board, signal) => {
          board.beginRun(name, request.stage);
          const exitCode = await spawnPlaywright(project.root, args, env, {
            onEvent: board.event,
            onOutput: board.output,
            signal,
          });
          board.endRun(exitCode);
          return exitCode;
        },
      );
    },

    stopTask: () => tasks.stop(),

    openReport: async (name, body) => {
      const project = find(name);
      const kind = body.kind === 'playwright' ? 'playwright' : 'serenity';
      const stage = typeof body.stage === 'string' ? body.stage : undefined;
      const { stage: opened, child } = await startReport(
        project.root,
        { playwright: kind === 'playwright', env: stage },
        () => {},
      );
      track(child);
      return { stage: opened };
    },

    openTrace: async (name, body) => {
      const project = find(name);
      const trace = parseTracePath(project.root, body.trace);
      track(
        spawn(process.execPath, [resolvePlaywrightCli(project.root), 'show-trace', trace], {
          cwd: project.root,
          stdio: 'ignore',
          windowsHide: true,
        }),
      );
    },

    create: async (body) => {
      const request = parseCreateRequest(body);
      if (request.kind === 'spec') {
        const project = find(request.project);
        const file = newSpec(project.root, request.specKind, request.name);
        overviews.delete(project.name);
        return { created: [path.relative(root, file).replaceAll('\\', '/')] };
      }
      if (request.kind === 'stage') {
        const project = find(request.project);
        newEnvironment(project.root, {
          name: request.name,
          baseUrl: request.baseUrl,
          apiUrl: request.apiUrl,
          withDatabase: request.withDatabase,
        });
        overviews.delete(project.name);
        return {
          created: [`projects/${project.name}/environments/${request.name}.ts`],
          hint: `Provide the secrets of the stage in a git-ignored projects/${project.name}/.env.${request.name}.`,
        };
      }
      const dir = path.join(root, 'projects', request.name);
      const files = init({ dir, name: request.name, baseUrl: request.baseUrl, apiUrl: request.apiUrl });
      return {
        created: files.map((file) => `projects/${request.name}/${file}`),
        hint: 'Run "npm install" in the repository root, then "npx playwright install chromium".',
      };
    },

    agents: () =>
      agentsByGroup.map((name) => ({
        name,
        shortcut: agents[name].shortcut,
        title: agents[name].title,
        hint: agents[name].hint,
        group: agents[name].group,
        ...(agents[name].ask ? { ask: agents[name].ask } : {}),
        project: name !== 'reviewer',
      })),

    chat: () => chat.snapshot() ?? null,

    startChat: (body) => {
      const agent = agentByName(requiredString(body, 'agent'));
      if (!agent) {
        throw new HttpError(
          400,
          `Unknown agent. Agents: ${agentNames.map((name) => agents[name].shortcut).join(', ')}.`,
        );
      }
      const name = optionalString(body, 'project');
      const input = optionalString(body, 'input');
      if (input && input.length > 20_000) {
        throw new HttpError(413, 'The text is too long – link the page or ticket instead.');
      }
      return chat.start({
        agent,
        ...(name ? { project: find(name) } : {}),
        ...(input ? { input } : {}),
        libraryCases: body.libraryCases === true,
        gherkin: body.gherkin === true,
      });
    },

    chatMessage: (body) => chat.send(requiredString(body, 'text')),

    chatAnswer: (body) => {
      const item = body.item;
      if (typeof item !== 'number') {
        throw new HttpError(400, '"item" is missing.');
      }
      const content = body.content;
      chat.answer(item, {
        value: optionalString(body, 'value'),
        ...(content && typeof content === 'object' && !Array.isArray(content)
          ? { content: content as Record<string, unknown> }
          : {}),
        decline: body.decline === true,
      });
    },

    chatCancel: () => chat.cancel(),

    chatEnd: () => chat.end() ?? null,

    dispose: () => {
      chat.dispose();
      tasks.dispose();
      for (const child of children) {
        child.kill();
      }
    },
  };
}
