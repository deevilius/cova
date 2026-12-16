import type { AiAccessLevel, EnvironmentDefinition } from './schema';

/** An environment together with the project it belongs to. */
export interface ProjectEnvironment {
  project: string;
  environment: EnvironmentDefinition;
}

/** What an AI agent may do at a URL, and why. */
export interface AiAccess {
  level: AiAccessLevel;
  /** The environment the URL belongs to; undefined for an unknown site (then the level is `ask`). */
  match?: ProjectEnvironment;
}

const strictness: Record<AiAccessLevel, number> = { auto: 0, ask: 1, blocked: 2 };

/** Pages without content of an application under test. */
const BLANK = /^about:blank$/i;

/**
 * The access level an AI agent has at `url`: the `ai` level of the environment whose `baseUrl` or `apiUrl` it
 * belongs to (same origin, path below the base path). If several environments match, the strictest wins, so
 * a production environment sharing a host with a test stage stays `blocked`. Unknown sites are `ask`.
 */
export function aiAccessFor(url: string, environments: readonly ProjectEnvironment[]): AiAccess {
  if (BLANK.test(url.trim())) {
    return { level: 'auto' };
  }
  const target = parse(url);
  if (!target) {
    return { level: 'ask' };
  }
  if (target.protocol !== 'http:' && target.protocol !== 'https:') {
    return { level: 'ask' };
  }

  let best: AiAccess | undefined;
  for (const candidate of environments) {
    const { baseUrl, apiUrl, ai } = candidate.environment;
    // a blocked environment blocks its whole host, not only the paths below its base URL
    const matches = [baseUrl, apiUrl].some(
      (base) => base !== undefined && (ai === 'blocked' ? sameOrigin(target, base) : isBelow(target, base)),
    );
    if (matches && (!best || strictness[ai] > strictness[best.level])) {
      best = { level: ai, match: candidate };
    }
  }
  return best ?? { level: 'ask' };
}

function parse(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

function sameOrigin(target: URL, base: string): boolean {
  return parse(base)?.origin === target.origin;
}

function isBelow(target: URL, base: string): boolean {
  const root = parse(base);
  if (!root || root.origin !== target.origin) {
    return false;
  }
  const basePath = root.pathname.endsWith('/') ? root.pathname : `${root.pathname}/`;
  const path = target.pathname.endsWith('/') ? target.pathname : `${target.pathname}/`;
  return path.startsWith(basePath);
}
