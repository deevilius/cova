import type { AgentSession, SessionEvents } from '../acp/session.js';
import { CliError } from '../output.js';

/** An open session with an agent and how to end it. */
export interface AgentConnection {
  session: AgentSession;
  /** Which transport the session runs on – shown to the tester and written to the audit log. */
  backend: 'sdk' | 'acp';
  close(): void;
}

export interface OpenAgentOptions {
  /** Custom agent id, e.g. `cova-generator`. */
  agent: string;
  cwd: string;
  version: string;
  events: SessionEvents;
  /** A maintenance session: guard-rail files are asked instead of refused (ACP: `GuardedEvents` alone). */
  maintain?: boolean;
}

/** `sdk`, `acp` or `auto` (default): from `COVA_AI_BACKEND`. */
export function backendChoice(env: NodeJS.ProcessEnv = process.env): 'sdk' | 'acp' | 'auto' {
  const value = env.COVA_AI_BACKEND?.trim().toLowerCase();
  if (!value || value === 'auto') {
    return 'auto';
  }
  if (value === 'sdk' || value === 'acp') {
    return value;
  }
  throw new CliError(`COVA_AI_BACKEND must be sdk, acp or auto – not "${env.COVA_AI_BACKEND}".`);
}

/** The session on the GitHub Copilot SDK (decision 0005). */
async function openSdk(options: OpenAgentOptions): Promise<AgentConnection> {
  const { openSdkSession } = await import('./copilotSdk.js');
  const opened = await openSdkSession({
    ...options,
    ...(process.env.COVA_AI_MODEL ? { model: process.env.COVA_AI_MODEL } : {}),
  });
  return { ...opened, backend: 'sdk' };
}

/** The session on Copilot CLI over ACP – the fallback where the SDK is not installed or does not start. */
async function openAcp(options: OpenAgentOptions): Promise<AgentConnection> {
  const { COPILOT_INSTALL_HINT, findCopilot } = await import('../commands/agent.js');
  const { spawnCopilotAcp } = await import('../acp/connection.js');
  const { openAgentSession } = await import('../acp/session.js');
  const copilot = findCopilot();
  if (!copilot) {
    throw new CliError(`GitHub Copilot CLI not found. ${COPILOT_INSTALL_HINT}`);
  }
  const process = spawnCopilotAcp(copilot, { agent: options.agent, cwd: options.cwd });
  const close = () => {
    process.connection.close();
    process.child.kill();
  };
  try {
    const { agent, cwd, version, events } = options;
    const session = await openAgentSession(process.connection, { agent, cwd, version, events });
    return { session, close, backend: 'acp' };
  } catch (error) {
    close();
    throw error;
  }
}

/**
 * Opens a session with a COVA agent: on the Copilot SDK, or – with `COVA_AI_BACKEND=acp`, or when the SDK is not
 * installed or its runtime does not start – on Copilot CLI over ACP. Either way the guard rails, approvals and
 * audit log sit in `options.events`.
 */
export async function openAgentConnection(
  options: OpenAgentOptions,
  choice = backendChoice(),
): Promise<AgentConnection> {
  if (choice === 'acp') {
    return openAcp(options);
  }
  if (choice === 'sdk') {
    return openSdk(options);
  }
  try {
    return await openSdk(options);
  } catch (error) {
    options.events.warn(`${(error as Error).message} Using GitHub Copilot CLI (ACP) instead.`);
    return openAcp(options);
  }
}
