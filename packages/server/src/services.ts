import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import path from 'node:path';

import { environmentPatternLabel, findEnvironment } from '@comdirect-qa/cova-core/config';
import { agentByName, agentNames, agents, agentsByGroup } from '@comdirect-qa/cova-engine/commands/agent.js';
import { debugInvocation } from '@comdirect-qa/cova-engine/commands/debug.js';
import { doctorItems, doctorVerdict } from '@comdirect-qa/cova-engine/commands/doctor.js';
import { type LibraryCase, scanLibrary } from '@comdirect-qa/cova-engine/commands/library.js';
import { summarizeEnvironments } from '@comdirect-qa/cova-engine/commands/env.js';
import { init } from '@comdirect-qa/cova-engine/commands/init.js';
import { projectOverview, type ProjectOverview, tagCounts } from '@comdirect-qa/cova-engine/commands/list.js';
import { newEnvironment } from '@comdirect-qa/cova-engine/commands/newEnvironment.js';
import { newSpec } from '@comdirect-qa/cova-engine/commands/newSpec.js';
import { startReport } from '@comdirect-qa/cova-engine/commands/report.js';
import {
  resolvePlaywrightCli,
  type RunOptions,
  spawnPlaywright,
} from '@comdirect-qa/cova-engine/commands/run.js';
import type { FailedTest } from '@comdirect-qa/cova-engine/commands/summary.js';
import { bugDraft } from '@comdirect-qa/cova-engine/quality/failures.js';
import { domainOfSpec } from '@comdirect-qa/cova-engine/domains.js';
import { isJiraKey } from '@comdirect-qa/cova-engine/quality/jiraKeys.js';
import { killTree } from '@comdirect-qa/cova-engine/killTree.js';
import { loadEnvironments } from '@comdirect-qa/cova-engine/project.js';
import { commandLine, runProjectsMonitored } from '@comdirect-qa/cova-engine/runProjects.js';
import { collectRuns, type RunRecord } from '@comdirect-qa/cova-engine/model/results.js';
import { historyOf, readHistory } from '@comdirect-qa/cova-engine/ui/history.js';
import { readMemory, writeMemory } from '@comdirect-qa/cova-engine/ui/memory.js';
import { previewRun } from '@comdirect-qa/cova-engine/ui/preview.js';
import { findWorkspace, type ProjectInfo, type Workspace } from '@comdirect-qa/cova-engine/workspace.js';
import type { OverviewInfo, StudioServices } from './api.js';
import { type ChatBackend, ChatManager, type ChatState } from './chat.js';
import { rawRepoFile, readRepoFile, saveRepoFile } from './files.js';
import { HttpError, optionalString, requiredString } from './http.js';
import { parseCreateRequest, parseRunRequest, parseTracePath, type RunRequest } from './requests.js';
import { qualityServices } from './quality.js';
import type { Connections } from '@comdirect-qa/cova-engine/quality/connections.js';
import { SyncManager } from './sync.js';
import { TaskRunner } from './tasks.js';

/** How long sync waits after a save in the editor and after an agent's turn – so a burst of edits is one commit. */
export const SYNC_AFTER_SAVE_MS = 30_000;
export const SYNC_AFTER_TURN_MS = 2 * 60_000;

/** The options of `cova run` for a run request. */
export function runOptionsOf(request: RunRequest): RunOptions {
  return {
    env: request.stage,
    ...(request.browsers.length ? { browsers: request.browsers.join(',') } : {}),
    ...(request.tags.length ? { tags: request.tags } : {}),
    ...(request.excludeTags.length ? { excludeTags: request.excludeTags } : {}),
    ...(request.domains.length ? { domains: request.domains } : {}),
    ...(request.lastFailed ? { lastFailed: true } : {}),
    ...(request.target || request.targets
      ? { extraArgs: [...(request.target ? [request.target] : []), ...(request.targets ?? [])] }
      : {}),
  };
}

/** The domains that have tests, in the order and with the titles of the catalog. */
function domainCounts({ project, catalog }: ProjectOverview): OverviewInfo['domains'] {
  const counts = new Map<string, number>();
  for (const { file } of catalog.tests) {
    const domain = domainOfSpec(file);
    if (domain) {
      counts.set(domain, (counts.get(domain) ?? 0) + 1);
    }
  }
  return scanLibrary(project.root, project.name).domains.flatMap(({ name, title }) =>
    counts.has(name) ? [{ name, title, count: counts.get(name)! }] : [],
  );
}

/** The tests of a project for the browser: Playwright's list plus browsers and tag counts. */
export function overviewInfo(overview: ProjectOverview): OverviewInfo {
  return {
    project: overview.project.name,
    root: overview.project.root,
    browsers: overview.browsers,
    tags: tagCounts(overview.catalog.tests).map(([tag, count]) => ({ tag, count })),
    domains: domainCounts(overview),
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
  options: { sync?: SyncManager | boolean; connections?: Connections; practice?: boolean } = {},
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
  const busy = new Set<ChatState['status']>(['starting', 'working', 'waiting']);
  const sync =
    options.sync instanceof SyncManager
      ? options.sync
      : options.sync
        ? new SyncManager(root, publish, { isBusy: () => busy.has(chat.snapshot()?.status ?? 'ended') })
        : undefined;
  let lastChatStatus: ChatState['status'] | undefined;
  // an agent's turn that ended, or a chat that ended, is a reason to sync
  const publishChat = (type: string, data: unknown) => {
    publish(type, data);
    const status = type === 'chat' ? (data as ChatState | undefined)?.status : undefined;
    if (sync && status && status !== lastChatStatus) {
      if (status === 'ended') {
        sync.request('after a chat with an agent', 5_000);
      } else if (status === 'idle' && lastChatStatus && busy.has(lastChatStatus)) {
        sync.request('after a chat with an agent', SYNC_AFTER_TURN_MS);
      }
    }
    lastChatStatus = status ?? lastChatStatus;
  };
  const chat = new ChatManager(root, version, publishChat, chatBackend);
  sync?.start();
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
    quality: qualityServices({
      root,
      workspace,
      find,
      ...(options.connections ? { connections: options.connections } : {}),
    }),
    files: {
      read: (file) => readRepoFile(root, file),
      raw: (file) => rawRepoFile(root, file),
      save: (body) => {
        const saved = saveRepoFile(root, body.path, body.content, body.hash);
        publish('file-saved', { path: saved.path, hash: saved.hash });
        sync?.changed('after an edit in Studio', SYNC_AFTER_SAVE_MS);
        return saved;
      },
    },
    ...(sync
      ? {
          sync: {
            status: () => sync.status(),
            act: async (body) => {
              const action = body.action;
              if (action === 'enable' || action === 'disable') {
                return sync.setEnabled(action === 'enable');
              }
              if (action === 'ticket') {
                const key = typeof body.key === 'string' ? body.key.trim().toUpperCase() : '';
                if (!isJiraKey(key)) {
                  throw new HttpError(400, '"key" is a Jira key like QA-123.');
                }
                try {
                  return await sync.startTicket(key);
                } catch (error) {
                  throw new HttpError(409, (error as Error).message);
                }
              }
              if (action !== undefined && action !== 'sync') {
                throw new HttpError(400, '"action" is sync, enable, disable or ticket.');
              }
              return sync.sync('on request');
            },
            report: async () => ({ report: await sync.report() }),
          },
        }
      : {}),
    session: async () => {
      const current = workspace();
      const memory = readMemory(root);
      return {
        version,
        workspace: path.basename(current.root),
        root: current.root,
        ...(options.practice ? { practice: true as const } : {}),
        projects: current.projects.map(({ name, title, description, octane }) => ({
          name,
          ...(title ? { title } : {}),
          ...(description ? { description } : {}),
          ...(octane === false ? { octane } : {}),
        })),
        last: {
          ...memory.session,
          ...(memory.browsers ? { browsers: memory.browsers } : {}),
          ...(memory.tags ? { tags: memory.tags } : {}),
        },
      };
    },

    stages: async (name, stage) => {
      const project = workspace().projects.find((candidate) => candidate.name === name);
      if (!project) {
        return undefined;
      }
      const environments = await loadEnvironments(project.root);
      const others = environmentPatternLabel(environments);
      if (stage !== undefined && !findEnvironment(environments, stage)) {
        const known = others ?? environments.map((environment) => environment.name).join(', ');
        throw new HttpError(404, `No stage "${stage}". Possible: ${known}.`);
      }
      return {
        stages: summarizeEnvironments(name, environments, stage),
        ...(others ? { others } : {}),
      };
    },

    results: async () => {
      const history = readHistory(root);
      const libraries = new Map<string, LibraryCase[]>();
      const caseOf = (project: ProjectInfo, ids: string[] = []) => {
        if (ids.length > 0 && !libraries.has(project.name)) {
          libraries.set(project.name, scanLibrary(project.root, project.name).cases);
        }
        return libraries.get(project.name)?.find(({ id }) => ids.includes(id));
      };
      const withDraft = (run: RunRecord, test: FailedTest) => {
        const testCase = caseOf(run.project, test.caseIds);
        return {
          ...test,
          draft: bugDraft({
            title: test.title,
            location: `spec/${test.location}`,
            project: test.project,
            stage: run.stage,
            finished: run.finished,
            error: test.details ?? test.error,
            ...(testCase ? { testCase } : {}),
          }),
        };
      };
      return collectRuns(workspace().projects).map((run) => ({
        project: run.project.name,
        stage: run.stage,
        finished: run.finished,
        summary: {
          ...run.summary,
          failures: run.summary.failures.map((test) => withDraft(run, test)),
        },
        reports: run.reports,
        history: historyOf(history, run.project.name, run.stage),
      }));
    },

    overview: async (name, refresh) => overviewInfo(await overviewOf(find(name), refresh)),

    preview: async (name, query) => {
      const overview = await overviewOf(find(name));
      return previewRun([overview], {
        env: query.stage,
        browsers: query.browsers,
        tags: query.tags,
        domains: query.domains,
      });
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
      const ticket = optionalString(body, 'ticket');
      if (ticket && !isJiraKey(ticket)) {
        throw new HttpError(400, 'ticket must be a Jira key, e.g. SHOP-123.');
      }
      if (input && input.length > 20_000) {
        throw new HttpError(413, 'The text is too long – link the page or ticket instead.');
      }
      return chat.start({
        agent,
        ...(name ? { project: find(name) } : {}),
        ...(input ? { input } : {}),
        libraryCases: body.libraryCases === true,
        gherkin: body.gherkin === true,
        ...(ticket ? { ticket } : {}),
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

    dispose: async () => {
      chat.dispose();
      for (const child of children) {
        killTree(child);
      }
      await Promise.all([tasks.dispose(), sync?.dispose()]);
    },
  };
}
