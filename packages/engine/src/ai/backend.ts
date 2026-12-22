import type { AgentSession, SessionEvents } from './session.js';

/** An open session with an agent and how to end it. */
export interface AgentConnection {
  session: AgentSession;
  close(): void;
}

export interface OpenAgentOptions {
  /** Custom agent id, e.g. `cova-generator`. */
  agent: string;
  cwd: string;
  version: string;
  events: SessionEvents;
  /** A maintenance session: guard-rail files are asked instead of refused. */
  maintain?: boolean;
}

/**
 * Opens a session with a COVA agent on the GitHub Copilot SDK (decision 0005) – for `cova ai` and the Studio chat.
 * The SDK is loaded when the first session opens. The guard rails, approvals and audit log sit in `options.events`.
 */
export async function openAgentConnection(options: OpenAgentOptions): Promise<AgentConnection> {
  const { openSdkSession } = await import('./copilotSdk.js');
  return openSdkSession({
    ...options,
    ...(process.env.COVA_AI_MODEL ? { model: process.env.COVA_AI_MODEL } : {}),
  });
}
