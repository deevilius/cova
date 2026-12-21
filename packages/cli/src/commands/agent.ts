import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { AuditLog } from '../acp/audit.js';
import { maintenanceBranch, maintenancePrompt } from '../acp/maintenance.js';
import { AcpUnavailable } from '../acp/session.js';
import { CliError } from '../output.js';
import { QA_DIR } from './qa.js';
import { type ChatRequest, runAgentChat } from '../ui/agentChat.js';
import { style, symbols } from '../ui/theme.js';
import { version } from '../version.js';
import { findWorkspace, type ProjectInfo } from '../workspace.js';

export type AgentName = 'planner' | 'generator' | 'healer' | 'reviewer' | 'analyst' | 'explorer';

/**
 * Where an agent belongs: test analysis (requirements, test cases and Gherkin for Octane, exploration) or test
 * automation (Playwright + Serenity/JS: test plans, specs and Screenplay code). The menus show the two groups apart.
 */
export type AgentGroup = 'analysis' | 'automation';

export const agentGroups: Record<AgentGroup, { title: string; hint: string }> = {
  analysis: {
    title: 'Test analysis & manual testing',
    hint: 'requirements, test cases and Gherkin for Octane, exploration',
  },
  automation: {
    title: 'Test automation',
    hint: 'Playwright + Serenity/JS: test plans, specs and Screenplay code',
  },
};

export interface AgentRequest {
  /** The project the agent works on (the reviewer works on the whole diff). */
  project?: ProjectInfo;
  /** What the tester typed after the command: a user story, a plan file, a spec[:line] or a base branch. */
  input?: string;
}

export interface AgentDefinition {
  /** Custom agent in `.github/agents/<id>.agent.md`. */
  id: string;
  /** Subcommand of `cova ai`, e.g. `heal`. */
  shortcut: string;
  title: string;
  hint: string;
  group: AgentGroup;
  /** What the tester is asked for in the menu; undefined: nothing to ask. */
  ask?: string;
  prompt: (request: AgentRequest, file: (input: string) => string) => string;
}

/** The COVA agents of `.github/agents/`, as `cova ai plan|write|heal|review|check|explore`. */
export const agents: Record<AgentName, AgentDefinition> = {
  planner: {
    id: 'cova-planner',
    shortcut: 'plan',
    title: 'Plan tests',
    group: 'automation',
    hint: 'user story → test plan in qa/features/',
    ask: 'User story or acceptance criteria (optional – the agent asks otherwise)',
    prompt: ({ project, input }) =>
      `Plan tests for project ${projectName(project)}. ` +
      (input ? `User story / acceptance criteria:\n\n${input}` : 'Ask me for the user story first.'),
  },
  generator: {
    id: 'cova-generator',
    shortcut: 'write',
    title: 'Write tests',
    group: 'automation',
    hint: 'plan or description → Screenplay code + specs',
    ask: 'Plan file or a short description of the test',
    prompt: ({ project, input }, file) =>
      input
        ? `Write the tests for project ${projectName(project)} from ${file(input)}.`
        : `Write tests for project ${projectName(project)}. Ask me for the plan file or a description first.`,
  },
  healer: {
    id: 'cova-healer',
    shortcut: 'heal',
    title: 'Fix a failing test',
    group: 'automation',
    hint: 'diagnose: test, app bug, environment or flaky',
    ask: 'Failing spec (path[:line]) – empty: the failures of the last run',
    prompt: ({ project, input }, file) =>
      input
        ? `Fix the failing test ${file(input)} in project ${projectName(project)}.`
        : `Find and fix the tests of project ${projectName(project)} that failed in the last run ` +
          `(results under projects/${projectName(project)}/target/).`,
  },
  reviewer: {
    id: 'cova-reviewer',
    shortcut: 'review',
    title: 'Review test changes',
    group: 'automation',
    hint: 'read-only review against the rulebook',
    prompt: ({ project, input }) =>
      `Review the test changes against ${input || 'main'}` +
      (project ? `, in project ${project.name}.` : '.'),
  },
  analyst: {
    id: 'cova-analyst',
    shortcut: 'check',
    title: 'Check a requirement',
    group: 'analysis',
    hint: 'Confluence page or Jira ticket → criteria catalog → review comment with questions',
    ask: 'Confluence page (URL or page id) or Jira ticket (key)',
    // started through `cova ai check` (one run, no chat); this prompt is only the fallback for a chat
    prompt: ({ input }) =>
      input
        ? `Check the requirement ${input}: run "npx cova ai check ${input} --print" once and follow its instructions.`
        : 'Ask me for the Confluence page (URL or id) or the Jira ticket (key) first, then run ' +
          '"npx cova ai check <page|ticket> --print" once.',
  },
  explorer: {
    id: 'cova-explorer',
    shortcut: 'explore',
    title: 'Explore the app',
    group: 'analysis',
    hint: 'find and reproduce bugs → report in qa/sessions/',
    ask: 'Area, page or charter to explore (optional – the agent asks otherwise)',
    prompt: ({ project, input }) =>
      `Explore the application of project ${projectName(project)}. ` +
      (input ? `Focus / charter:\n\n${input}` : 'Ask me for the area, page or charter first.'),
  },
};

export const agentNames = Object.keys(agents) as AgentName[];

/** `plan` → `planner`, `heal` → `healer`, …; also accepts `cova-planner` and the agent names themselves. */
export function agentByName(name: string | undefined): AgentName | undefined {
  if (!name) {
    return undefined;
  }
  const normalized = name.toLowerCase().replace(/^cova-/, '');
  return agentNames.find((agent) => agent === normalized || agents[agent].shortcut === normalized);
}

export const agentShortcuts = agentNames.map((agent) => agents[agent].shortcut);

/** The agents ordered by group – test analysis first, then automation – as the menus list them. */
export const agentsByGroup: AgentName[] = (Object.keys(agentGroups) as AgentGroup[]).flatMap((group) =>
  agentNames.filter((agent) => agents[agent].group === group),
);

function projectName(project: ProjectInfo | undefined): string {
  return project?.name ?? '<ask me which project>';
}

/**
 * A file argument as a path from the repository root, so Copilot finds it: tried relative to the current
 * directory, then to the project. `spec/web/cart.spec.ts:12` → `projects/saucedemo/spec/web/cart.spec.ts:12`.
 * Anything that is not an existing file (e.g. a description) is passed on unchanged.
 */
export function repositoryPath(
  input: string,
  {
    workspaceRoot,
    project,
    cwd = process.cwd(),
  }: { workspaceRoot: string; project?: ProjectInfo; cwd?: string },
): string {
  const [, file = input, line = ''] = /^(.*?)(:\d+)?$/.exec(input) ?? [];
  const candidates = [path.resolve(cwd, file), ...(project ? [path.resolve(project.root, file)] : [])];
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  if (!found) {
    return input;
  }
  return `${path.relative(workspaceRoot, found).split(path.sep).join('/')}${line}`;
}

/** Test plans of a project (`qa/features/<feature>/plan.md`), relative to the project. */
export function listPlans(root: string): string[] {
  const dir = path.join(root, QA_DIR, 'features');
  return fs.existsSync(dir)
    ? fs
        .readdirSync(dir, { withFileTypes: true })
        .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(dir, entry.name, 'plan.md')))
        .map((entry) => `${QA_DIR}/features/${entry.name}/plan.md`)
        .sort()
    : [];
}

/** The prompt an agent starts with. */
export function agentPrompt(
  agent: AgentName,
  request: AgentRequest,
  workspaceRoot: string,
  cwd = process.cwd(),
): string {
  const input = request.input?.trim() || undefined;
  return agents[agent].prompt({ ...request, input }, (file) =>
    repositoryPath(file, { workspaceRoot, project: request.project, cwd }),
  );
}

/**
 * The prompt for any AI chat (Copilot Chat in the IDE, or another tool): names the agent file first, so the
 * assistant reads the agent, the rulebook and the skills before it starts. `cova <agent> --print` prints it.
 */
export function portablePrompt(
  agent: AgentName,
  request: AgentRequest,
  workspaceRoot: string,
  cwd = process.cwd(),
): string {
  const file = `.github/agents/${agents[agent].id}.agent.md`;
  return (
    `Act as the COVA agent ${agents[agent].id}: read ${file} and the files it links to ` +
    '(the rulebook .github/copilot-instructions.md and the skills) and follow them exactly.\n\n' +
    agentPrompt(agent, request, workspaceRoot, cwd)
  );
}

/** Copilot CLI arguments: an interactive session with the custom agent, started with the prompt. */
export function agentInvocation(agent: AgentName, prompt: string): string[] {
  return [`--agent=${agents[agent].id}`, `--interactive=${prompt}`];
}

export interface CopilotCommand {
  command: string;
  /** Arguments before Copilot's own, e.g. the script of an npm installation. */
  args: string[];
}

/**
 * Finds GitHub Copilot CLI on the PATH (or `COVA_COPILOT`). Started without a shell, so the prompt reaches it
 * unchanged: on Windows `copilot.exe`, or the JavaScript entry of an npm installation behind `copilot.cmd`.
 */
export function findCopilot(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): CopilotCommand | undefined {
  if (env.COVA_COPILOT) {
    return fs.existsSync(env.COVA_COPILOT) ? fromFile(env.COVA_COPILOT, platform) : undefined;
  }
  const pathValue = env.PATH ?? env.Path ?? '';
  const directories = pathValue.split(platform === 'win32' ? ';' : ':').filter(Boolean);
  for (const directory of directories) {
    const names = platform === 'win32' ? ['copilot.exe', 'copilot.cmd'] : ['copilot'];
    for (const name of names) {
      const file = path.join(directory, name);
      if (fs.existsSync(file)) {
        const command = fromFile(file, platform);
        if (command) {
          return command;
        }
      }
    }
  }
  return undefined;
}

function fromFile(file: string, platform: NodeJS.Platform): CopilotCommand | undefined {
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(file)) {
    const script = npmEntry(path.join(path.dirname(file), 'node_modules', '@github', 'copilot'));
    return script ? { command: process.execPath, args: [script] } : undefined;
  }
  return { command: file, args: [] };
}

function npmEntry(packageDir: string): string | undefined {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(packageDir, 'package.json'), 'utf8')) as {
      bin?: string | Record<string, string>;
    };
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.copilot;
    return bin ? path.join(packageDir, bin) : undefined;
  } catch {
    return undefined;
  }
}

export const COPILOT_INSTALL_HINT =
  'Install GitHub Copilot CLI (npm install -g @github/copilot, or let VS Code install it), sign in with "copilot", ' +
  'then try again – or add --print to get the prompt for Copilot Chat or any other chat. More: cova docs agents';

export interface RunAgentOptions {
  /** Only print the prompt (for Copilot Chat or any other chat) instead of starting Copilot CLI. */
  print?: boolean;
  /** Hand the terminal over to Copilot CLI (its own chat) instead of talking to the agent inside cova. */
  handover?: boolean;
  /** A maintenance session: guard-rail files may be changed, each with the tester's OK (see acp/maintenance.ts). */
  maintain?: boolean;
}

export interface AgentOutcome {
  exitCode: number;
  /** Files the agent changed (paths from the repository root) – only known for a chat inside cova. */
  changedFiles: string[];
}

/** A step the menu offers after an agent: the next agent with its input, or a run of specs. */
export type NextStep = { label: string; agent: AgentName; input: string } | { label: string; run: string[] };

/**
 * What to do after an agent, from the files it changed: a report → plan tests, a plan → write tests,
 * specs → run them. Spec paths are relative to the project, as `cova run` takes them.
 */
export function nextSteps(agent: AgentName, files: string[], project?: ProjectInfo): NextStep[] {
  const inProject = (file: string) => (project ? file.startsWith(`projects/${project.name}/`) : true);
  const testPlans = files.filter((file) => inProject(file) && /\/qa\/features\/[^/]+\/plan\.md$/.test(file));
  const reports = files.filter((file) => inProject(file) && /\/qa\/sessions\/[^/]+\/report\.md$/.test(file));
  const specs = files
    .filter((file) => inProject(file) && file.endsWith('.spec.ts'))
    .map((file) => (project ? file.slice(`projects/${project.name}/`.length) : file));
  switch (agent) {
    case 'explorer':
      return reports.map((report) => ({
        label: `Plan regression tests from ${report}`,
        agent: 'planner',
        input: report,
      }));
    case 'planner':
      return testPlans.map((plan) => ({
        label: `Write the tests of ${plan}`,
        agent: 'generator',
        input: plan,
      }));
    case 'generator':
    case 'healer':
      return specs.length > 0 ? [{ label: `Run ${specs.join(', ')}`, run: specs }] : [];
    default:
      return [];
  }
}

/** A chat inside cova needs a terminal on both ends; everything else keeps the hand-over. */
function canChat(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

/**
 * `cova ai <plan|write|heal|review|explore>` – talks to a COVA agent of GitHub Copilot CLI. In a terminal the chat
 * runs inside cova (over ACP); with `--handover` (or without a terminal) cova hands the terminal over to Copilot.
 * Copilot is started in the repository root, so it finds the rulebook, skills and agents in `.github/`.
 */
export async function runAgent(
  agent: AgentName,
  request: AgentRequest,
  options: RunAgentOptions = {},
): Promise<number> {
  return (await runAgentSession(agent, request, options)).exitCode;
}

/** {@link runAgent}, with the files the agent changed – the menu offers the next step from them. */
export async function runAgentSession(
  agent: AgentName,
  request: AgentRequest,
  { print = false, handover = false, maintain = false }: RunAgentOptions = {},
): Promise<AgentOutcome> {
  const workspaceRoot = agentRoot(agent, request);
  if (maintain) {
    // only the chat inside cova, where the guard rails see every step – never a hand-over or a printed prompt
    const branch = maintenanceBranch(workspaceRoot, { interactive: canChat() });
    const chat = agentChatRequest(agent, request);
    const result = await runAgentChat({
      ...chat,
      firstPrompt: `${maintenancePrompt(branch)}\n\n${chat.firstPrompt}`,
      maintain: { branch },
    });
    return { exitCode: 0, changedFiles: result.changedFiles };
  }
  if (print) {
    // the prompt alone on stdout, so it can be piped: cova ai heal … --print | clip
    console.log(portablePrompt(agent, request, workspaceRoot));
    if (process.stdout.isTTY) {
      console.error(
        style.dim(
          `\n${symbols.info} Paste this into Copilot Chat (agent mode) or any AI chat opened on the repository root.` +
            ` Copy it directly: add | clip (Windows) or | pbcopy (macOS).`,
        ),
      );
    }
    return { exitCode: 0, changedFiles: [] };
  }

  const chat = agentChatRequest(agent, request);
  const { copilot, firstPrompt: prompt } = chat;
  if (!handover && canChat()) {
    try {
      const result = await runAgentChat(chat);
      return { exitCode: 0, changedFiles: result.changedFiles };
    } catch (error) {
      if (!(error instanceof AcpUnavailable)) {
        throw error;
      }
      console.log(style.yellow(`${symbols.warn} ${error.message} Handing over to Copilot CLI instead.\n`));
    }
  }
  return { exitCode: await handOver(copilot, agent, prompt, workspaceRoot), changedFiles: [] };
}

/** The repository root the agents work in (where `.github/agents/` is) – an error without the agent's file. */
function agentRoot(agent: AgentName, request: AgentRequest): string {
  const workspaceRoot = findWorkspace(request.project?.root ?? process.cwd())?.root ?? process.cwd();
  if (!fs.existsSync(path.join(workspaceRoot, '.github', 'agents', `${agents[agent].id}.agent.md`))) {
    throw new CliError(
      `The agent ${agents[agent].id} is not in ${path.join(workspaceRoot, '.github', 'agents')}. ` +
        'The agents need the COVA repository.',
    );
  }
  return workspaceRoot;
}

/** What a chat with an agent needs (repository root, first prompt, Copilot CLI) – also for the chat of the cova app. */
export function agentChatRequest(agent: AgentName, request: AgentRequest): ChatRequest {
  const workspaceRoot = agentRoot(agent, request);
  const copilot = findCopilot();
  if (!copilot) {
    throw new CliError(`GitHub Copilot CLI not found. ${COPILOT_INSTALL_HINT}`);
  }
  return {
    agent: agents[agent].id,
    title: agents[agent].title,
    firstPrompt: agentPrompt(agent, request, workspaceRoot),
    workspaceRoot,
    version,
    copilot,
  };
}

/** The terminal belongs to Copilot CLI until the tester exits it. */
function handOver(
  copilot: CopilotCommand,
  agent: AgentName,
  prompt: string,
  workspaceRoot: string,
): Promise<number> {
  console.log(
    `${style.accent(symbols.section)} ${style.bold(`Handing over to ${agents[agent].id}`)} ${style.dim('– GitHub Copilot CLI')}`,
  );
  console.log(style.dim(`  ${prompt.split('\n')[0]}`));
  console.log(style.dim('  Exit Copilot with /exit (or Ctrl+C twice) to return.\n'));

  const audit = AuditLog.start(workspaceRoot, { agent: agents[agent].id, mode: 'handover', cova: version });
  audit.write('prompt', { text: prompt });
  audit.write('warning', {
    message: 'Copilot CLI runs its own chat: its steps are not in this log, only start and end.',
  });
  return new Promise((resolve, reject) => {
    const child = spawn(copilot.command, [...copilot.args, ...agentInvocation(agent, prompt)], {
      cwd: workspaceRoot,
      stdio: 'inherit',
    });
    child.on('error', (error) => {
      audit.write('session-end', { error: error.message });
      reject(new CliError(`Could not start GitHub Copilot CLI: ${error.message}. ${COPILOT_INSTALL_HINT}`));
    });
    child.on('exit', (code, signal) => {
      audit.write('session-end', { exitCode: code, signal });
      if (code === 127) {
        // e.g. VS Code's copilot launcher when Copilot CLI itself is not installed yet
        console.log(style.yellow(`\n${symbols.warn} ${COPILOT_INSTALL_HINT}`));
      }
      resolve(signal ? 1 : (code ?? 1));
    });
  });
}
