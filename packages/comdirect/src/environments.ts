import {
  type AiAccessLevel,
  defineEnvironment,
  type EnvironmentDefinition,
  type EnvironmentInput,
} from '@comdirect-qa/cova-core';

import { Tags } from './tags';

/**
 * Stages of the comdirect systems. No project has a `prod` environment – COVA does not run against production – but its
 * guard rails stay, should one ever be added.
 */
export const stages = ['dev', 'feat', 'test', 'prod'] as const;
export type Stage = (typeof stages)[number];

const defaults: Record<Stage, Partial<EnvironmentInput>> = {
  dev: {
    description: 'Development of one team',
    timeouts: { test: 60_000, expect: 10_000, action: 15_000, navigation: 30_000 },
  },
  feat: {
    description: 'Feature branch of one developer',
    timeouts: { test: 60_000, expect: 10_000, action: 15_000, navigation: 30_000 },
  },
  test: {
    description: 'Team branch of one team',
    timeouts: { test: 60_000, expect: 10_000, action: 15_000, navigation: 30_000 },
  },
  prod: { description: 'Production – read-only checks with test customers only', retries: 1 },
};

/** What AI agents may do per stage: dev/feat/test have synthetic data only, prod never. See {@link sharedEnvironments}. */
export const stageAiAccess: Record<Stage, AiAccessLevel> = {
  dev: 'auto',
  feat: 'auto',
  test: 'auto',
  prod: 'blocked',
};

/**
 * The environments all teams share. AI agents look around freely, but every interaction needs a person's OK: what one
 * of them changes affects everybody.
 */
export const sharedEnvironments: Readonly<Record<string, { description: string; ai: AiAccessLevel }>> = {
  test00: { description: 'Acceptance of the coming release, all teams', ai: 'ask' },
  test19: { description: 'The release currently in production, all teams', ai: 'ask' },
};

/** The shared environment that has the release in production; all others have the coming one. */
const productionReleaseEnvironment = 'test19';

export type ComdirectEnvironmentInput = Omit<EnvironmentInput, 'name' | 'ai'> & {
  /** Stage of the environment; also the environment name unless `name` is given. */
  stage: Stage;
  name?: string;
  /** Default: `ask` for {@link sharedEnvironments}, else {@link stageAiAccess}; production is always `blocked`. */
  ai?: AiAccessLevel;
};

/**
 * Declares an environment with the comdirect defaults:
 * - timeouts per stage, accessibility checks against WCAG 2.1 AA (BFSG),
 * - **production guard rails:** only `@prod-safe` tests, never `@destructive` ones, all databases read-only.
 *   They can be extended but not switched off.
 * - **release:** test19 and production have the current release and never run `@next` tests, all other environments
 *   have the coming one and never run `@outgoing` tests,
 * - **AI access** per stage ({@link stageAiAccess}): `auto` on dev/feat/test, `ask` on the shared test00 and test19,
 *   `blocked` on prod; an environment can be made stricter (`ai: 'ask'`).
 */
export function comdirectEnvironment(input: ComdirectEnvironmentInput): EnvironmentDefinition {
  const { stage, name, ...rest } = input;
  const stageDefaults = defaults[stage];
  const shared = name === undefined ? undefined : sharedEnvironments[name];
  const isProd = stage === 'prod';
  const otherRelease = isProd || name === productionReleaseEnvironment ? Tags.next : Tags.outgoing;

  // `production: true` makes all databases read-only – enforced once, in the environment schema of cova-core
  return defineEnvironment({
    ...stageDefaults,
    ...shared,
    ...rest,
    name: name ?? stage,
    timeouts: { ...stageDefaults.timeouts, ...rest.timeouts },
    accessibility: { standard: 'wcag21aa', ...rest.accessibility },
    onlyTags: isProd ? unique([Tags.prodSafe, ...(rest.onlyTags ?? [])]) : rest.onlyTags,
    excludeTags: unique([...(isProd ? [Tags.destructive] : []), otherRelease, ...(rest.excludeTags ?? [])]),
    production: isProd || rest.production,
    ai: rest.ai ?? shared?.ai ?? stageAiAccess[stage],
  });
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
