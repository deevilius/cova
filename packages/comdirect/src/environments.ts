import {
  type AiAccessLevel,
  defineEnvironment,
  type EnvironmentDefinition,
  type EnvironmentInput,
} from '@comdirect-qa/cova-core';

import { Tags } from './tags';

/** Test stages of the comdirect systems. */
export const stages = ['dev', 'feat', 'test', 'prod'] as const;
export type Stage = (typeof stages)[number];

const defaults: Record<Stage, Partial<EnvironmentInput>> = {
  dev: {
    description: 'Development',
    timeouts: { test: 60_000, expect: 10_000, action: 15_000, navigation: 30_000 },
  },
  feat: {
    description: 'Feature',
    timeouts: { test: 60_000, expect: 10_000, action: 15_000, navigation: 30_000 },
  },
  test: {
    description: 'Test',
    timeouts: { test: 60_000, expect: 10_000, action: 15_000, navigation: 30_000 },
  },
  prod: { description: 'Production – read-only checks with test customers only', retries: 1 },
};

/** What AI agents may do per stage: dev/feat/test have synthetic data only, prod never. */
export const stageAiAccess: Record<Stage, AiAccessLevel> = {
  dev: 'auto',
  feat: 'auto',
  test: 'auto',
  prod: 'blocked',
};

export type ComdirectEnvironmentInput = Omit<EnvironmentInput, 'name' | 'ai'> & {
  /** Stage of the environment; also the environment name unless `name` is given. */
  stage: Stage;
  name?: string;
  /** Defaults to the stage's level ({@link stageAiAccess}); production is always `blocked`. */
  ai?: AiAccessLevel;
};

/**
 * Declares an environment with the comdirect defaults:
 * - timeouts per stage, accessibility checks against WCAG 2.1 AA (BFSG),
 * - **production guard rails:** only `@prod-safe` tests, never `@destructive` ones, all databases read-only.
 *   They can be extended but not switched off.
 * - **AI access** per stage ({@link stageAiAccess}): `auto` on dev/feat/test, `blocked` on prod;
 *   a stage can be made stricter (`ai: 'ask'`).
 */
export function comdirectEnvironment(input: ComdirectEnvironmentInput): EnvironmentDefinition {
  const { stage, name, ...rest } = input;
  const stageDefaults = defaults[stage];
  const isProd = stage === 'prod';

  // `production: true` makes all databases read-only – enforced once, in the environment schema of cova-core
  return defineEnvironment({
    ...stageDefaults,
    ...rest,
    name: name ?? stage,
    timeouts: { ...stageDefaults.timeouts, ...rest.timeouts },
    accessibility: { standard: 'wcag21aa', ...rest.accessibility },
    onlyTags: isProd ? unique([Tags.prodSafe, ...(rest.onlyTags ?? [])]) : rest.onlyTags,
    excludeTags: isProd ? unique([Tags.destructive, ...(rest.excludeTags ?? [])]) : rest.excludeTags,
    production: isProd || rest.production,
    ai: rest.ai ?? stageAiAccess[stage],
  });
}

function unique<T>(values: T[]): T[] {
  return [...new Set(values)];
}
