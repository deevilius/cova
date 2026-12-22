import fs from 'node:fs';
import path from 'node:path';

import { writeIndex } from '@comdirect-qa/cova-engine/commands/qa.js';
import { Connections, type Service } from '@comdirect-qa/cova-engine/quality/connections.js';
import type { Workspace } from '@comdirect-qa/cova-engine/workspace.js';
import { bypassesProxy, MemoryCredentialStore } from '@comdirect-qa/cova-integrations';

import type { ChatBackend } from '../chat.js';
import { recordedAgents } from './agent.js';
import { JENKINS_JOB, PRACTICE_PROJECT, SHARED_SPACE, TEST_LEAD_FIELD, WORKSPACE } from './data.js';
import {
  PRACTICE_CLIENT_ID,
  PRACTICE_TOKEN,
  type PracticeServices,
  startPracticeServices,
} from './services.js';
import {
  PRACTICE_PROJECT_NAME,
  practiceRoot,
  preparePracticeWorkspace,
  seedLibrary,
  seedResults,
} from './workspace.js';

export { practiceRoot } from './workspace.js';
export { PRACTICE_TOKEN } from './services.js';

/** COVA Studio without any company system (decision 0012): what `cova app --demo` puts below the services. */
export interface Practice {
  workspace: Workspace;
  connections: Connections;
  agents: ChatBackend;
  services: PracticeServices;
  close(): Promise<void>;
}

/** Node.js started with `NODE_USE_ENV_PROXY=1` would look for the simulated services behind the company proxy. */
function reachDirectly(url: string, env: NodeJS.ProcessEnv): void {
  const name = env.no_proxy !== undefined && env.NO_PROXY === undefined ? 'no_proxy' : 'NO_PROXY';
  if (!bypassesProxy(new URL(url), env[name])) {
    env[name] = [env[name], '127.0.0.1'].filter(Boolean).join(',');
  }
}

/** Prepares the practice workspace below `target/practice/` and starts the simulated services. */
export async function startPractice(root: string, now: () => number = Date.now): Promise<Practice> {
  const workspace = preparePracticeWorkspace(root);
  const projectRoot = path.join(workspace.root, 'projects', PRACTICE_PROJECT_NAME);
  const tests = seedLibrary(projectRoot);
  writeIndex(projectRoot, PRACTICE_PROJECT_NAME);
  seedResults(workspace.root, projectRoot, now());

  const services = await startPracticeServices(now);
  reachDirectly(services.url, process.env);
  tests.forEach((test) => services.addOctaneTest(test));

  const settingsFile = path.join(practiceRoot(root), 'target', '.cova', 'connections.json');
  fs.rmSync(settingsFile, { force: true });
  // an empty environment and a store in memory: the real connections and tokens of the tester are never touched
  const connections = new Connections({
    root: workspace.root,
    env: {},
    settingsFile,
    store: new MemoryCredentialStore(),
  });
  const values: Array<[Service, Record<string, string>]> = [
    [
      'jira',
      {
        JIRA_URL: `${services.url}/jira`,
        JIRA_PROJECT: PRACTICE_PROJECT,
        JIRA_TEST_LEAD_FIELD: TEST_LEAD_FIELD,
      },
    ],
    [
      'octane',
      {
        OCTANE_URL: `${services.url}/octane`,
        OCTANE_SHARED_SPACE: SHARED_SPACE,
        OCTANE_WORKSPACE: WORKSPACE,
        OCTANE_CLIENT_ID: PRACTICE_CLIENT_ID,
      },
    ],
    ['jenkins', { JENKINS_URL: `${services.url}/jenkins`, JENKINS_USER: 'pat', JENKINS_JOB: JENKINS_JOB }],
    ['confluence', { CONFLUENCE_URL: `${services.url}/confluence` }],
  ];
  for (const [service, settings] of values) {
    await connections.save(service, settings, PRACTICE_TOKEN);
  }
  return {
    workspace,
    connections,
    agents: recordedAgents(services),
    services,
    close: () => services.close(),
  };
}
