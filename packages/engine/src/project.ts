import fs from 'node:fs';
import path from 'node:path';

import {
  describeEnvironments,
  type EnvironmentDefinition,
  environmentNames,
  findEnvironment,
  selectEnvironments,
} from '@comdirect-qa/cova-core';
import { config as loadDotenv } from 'dotenv';
import { createJiti } from 'jiti';

import { CliError, didYouMean } from './output.js';

export const CONFIG_FILE = 'playwright.config.ts';
export const ENVIRONMENTS_DIR = 'environments';
export const ENVIRONMENTS_INDEX = path.join(ENVIRONMENTS_DIR, 'index.ts');

/** Finds the COVA project directory: `dir` itself or the closest parent containing playwright.config.ts. */
export function findProjectRoot(dir: string): string {
  let current = path.resolve(dir);
  while (true) {
    if (fs.existsSync(path.join(current, CONFIG_FILE))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw new CliError(
        `No COVA project found in ${path.resolve(dir)} or its parents (missing ${CONFIG_FILE}). ` +
          `Create one with "cova new project <name>" or pass --dir.`,
      );
    }
    current = parent;
  }
}

/** Loads `environments/index.ts` of a project (TypeScript, via jiti). */
export async function loadEnvironments(root: string): Promise<EnvironmentDefinition[]> {
  const file = path.join(root, ENVIRONMENTS_INDEX);
  if (!fs.existsSync(file)) {
    throw new CliError(`Missing ${ENVIRONMENTS_INDEX} in ${root}. It must export "environments".`);
  }

  const jiti = createJiti(import.meta.url, { moduleCache: false });
  const module = (await jiti.import(file)) as {
    environments?: EnvironmentDefinition[];
    default?: EnvironmentDefinition[];
  };
  const environments = module.environments ?? module.default;

  if (!Array.isArray(environments)) {
    throw new CliError(
      `${ENVIRONMENTS_INDEX} must export an array: export const environments = [local, staging];`,
    );
  }
  return environments;
}

/**
 * The stages of `selector` a project has, for runs of several projects whose stages differ: the selector itself
 * without names or with `all`; `none` when the project has none of the named stages.
 */
export function ownStages(
  environments: EnvironmentDefinition[],
  selector: string | undefined,
): { env?: string; none: boolean } {
  const requested = (selector ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  if (requested.length === 0 || requested.includes('all')) {
    return { env: selector, none: false };
  }
  const own = requested.filter((name) => findEnvironment(environments, name));
  return { env: own.length > 0 ? own.join(',') : undefined, none: own.length === 0 };
}

/**
 * The stages a selector stands for (comma-separated names or `all`; empty: `fallback`, else the first stage).
 * Unknown names end with a hint at the closest stage, e.g. `Unknown stage "tset". Did you mean "test"?`.
 */
export function selectStages(
  environments: EnvironmentDefinition[],
  selector: string | undefined,
  { fallback, project }: { fallback?: string; project?: string } = {},
): EnvironmentDefinition[] {
  const prefix = project ? `${project}: ` : '';
  const names = environmentNames(environments);
  const requested = (selector ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const unknown = requested.filter((name) => name !== 'all' && !names.includes(name));
  if (unknown.length > 0) {
    throw new CliError(
      `${prefix}Unknown stage "${unknown[0]}".${didYouMean(unknown[0]!, names)} Stages: ${describeEnvironments(environments)}`,
    );
  }
  try {
    return selectEnvironments(environments, requested.length > 0 ? selector : fallback);
  } catch (error) {
    throw new CliError(`${prefix}${(error as Error).message}`);
  }
}

/** Loads `.env.<name>` files and `.env` the same way defineCovaConfig does. Existing variables win. */
export function loadDotenvFiles(root: string, environmentNames: string[]): void {
  const files = [...environmentNames.map((name) => `.env.${name}`), '.env'].map((file) =>
    path.join(root, file),
  );
  loadDotenv({ path: files, quiet: true });
}

export function writeFile(file: string, content: string, { force = false } = {}): void {
  if (fs.existsSync(file) && !force) {
    throw new CliError(`${file} already exists. Use --force to overwrite.`);
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

/** Upper-case prefix used for secrets of an environment: `staging-eu` → `STAGING_EU`. */
export function secretPrefix(environmentName: string): string {
  return environmentName.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

/** `staging-eu` → `stagingEu`, a valid identifier for imports. */
export function identifier(name: string): string {
  const camel = name.replace(/[-_]+([a-z0-9])/gi, (_, char: string) => char.toUpperCase());
  return /^[0-9]/.test(camel) ? `env${camel}` : camel;
}
