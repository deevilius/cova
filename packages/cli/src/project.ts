import fs from 'node:fs';
import path from 'node:path';

import type { EnvironmentDefinition } from '@comdirect-qa/voight-core';
import { config as loadDotenv } from 'dotenv';
import { createJiti } from 'jiti';

import { CliError } from './output';

export const CONFIG_FILE = 'playwright.config.ts';
export const ENVIRONMENTS_DIR = 'environments';
export const ENVIRONMENTS_INDEX = path.join(ENVIRONMENTS_DIR, 'index.ts');

/** Finds the Voight project directory: `dir` itself or the closest parent containing playwright.config.ts. */
export function findProjectRoot(dir: string): string {
  let current = path.resolve(dir);
  while (true) {
    if (fs.existsSync(path.join(current, CONFIG_FILE))) {
      return current;
    }
    const parent = path.dirname(current);
    if (parent === current) {
      throw new CliError(
        `No Voight project found in ${path.resolve(dir)} or its parents (missing ${CONFIG_FILE}). ` +
          `Create one with "voight init <dir>" or pass --dir.`,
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

  const jiti = createJiti(__filename, { moduleCache: false });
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

/** Loads `.env.<name>` files and `.env` the same way defineVoightConfig does. Existing variables win. */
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
