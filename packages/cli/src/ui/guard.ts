import path from 'node:path';

import type { EnvironmentDefinition } from '@comdirect-qa/cova-core';

import { CliError, warn } from '../output.js';
import { loadEnvironments, selectStages } from '../project.js';
import { answer, loadPrompts } from './prompts.js';
import { style } from './theme.js';

export interface ProductionGuardOptions {
  /** `--allow-production`: the person decided on the command line. */
  allow?: boolean;
  interactive: boolean;
}

/** The production stages (`production: true`) among the stages a selector stands for in the given projects. */
export async function productionStages(roots: string[], selector: string | undefined): Promise<string[]> {
  const names = new Set<string>();
  for (const root of roots) {
    const environments: EnvironmentDefinition[] = selectStages(await loadEnvironments(root), selector, {
      project: path.basename(root),
    });
    environments
      .filter((environment) => environment.production === true)
      .forEach((environment) => names.add(environment.name));
  }
  return [...names];
}

/**
 * Asks before anything runs against production: at a terminal the person types the stage name(s), without one
 * `--allow-production` is needed. Returns false when the person backs out. The tag guard rails of the core
 * (`onlyTags`) apply in any case.
 */
export async function confirmProduction(
  stages: string[],
  { allow = false, interactive }: ProductionGuardOptions,
): Promise<boolean> {
  if (stages.length === 0) {
    return true;
  }
  const list = stages.join(',');
  if (allow) {
    warn(`Production stage ${style.bold(list)} – allowed by --allow-production.`);
    return true;
  }
  if (!interactive) {
    throw new CliError(
      `${list} is a production stage. Add --allow-production if you really mean it ` +
        '(only tests allowed there will run).',
    );
  }
  const p = await loadPrompts();
  p.log.warn(
    `${style.bold(list)} ${stages.length > 1 ? 'are production stages' : 'is a production stage'}: real customers, ` +
      'real data. Only tests allowed there will run.',
  );
  const typed = await answer(
    await p.text({
      message: `Type ${style.bold(list)} to continue, or leave empty to cancel`,
      placeholder: list,
      defaultValue: '',
    }),
  );
  if (typed.trim() !== list) {
    p.log.info(typed.trim() ? `"${typed.trim()}" is not "${list}" – nothing started.` : 'Nothing started.');
    return false;
  }
  return true;
}
