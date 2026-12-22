import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

import { type ResolvedRules, resolveRules, type RuleSet, RulesError } from '@comdirect-qa/cova-core/rules';
import { createJiti } from 'jiti';

import { CliError } from './output.js';
import { findWorkspace } from './workspace.js';

/** The rules of the repository and, next to `playwright.config.ts`, those of a project (docs/guide/rules.md). */
export const RULES_FILE = 'cova.rules.ts';

/** How long loaded rules are kept: one command reads them once, the Studio server notices a change right away. */
const CACHE_MS = 2000;
const cache = new Map<string, { time: number; rules: ResolvedRules }>();

/** The rule files of a project: the shared one of the workspace first, then its own. */
export function rulesFiles(root: string): string[] {
  const workspace = findWorkspace(root)?.root;
  return [...new Set([...(workspace ? [workspace] : []), path.resolve(root)])]
    .map((dir) => path.join(dir, RULES_FILE))
    .filter((file) => fs.existsSync(file));
}

function loadFile(file: string): RuleSet {
  const jiti = createJiti(import.meta.url, {
    moduleCache: false,
    // the rules of this COVA, wherever the file is
    alias: {
      '@comdirect-qa/cova-core/rules': createRequire(import.meta.url).resolve(
        '@comdirect-qa/cova-core/rules',
      ),
    },
  });
  // synchronous on purpose: the library is scanned in many places that are not asynchronous
  const module = jiti(file) as { default?: RuleSet } & RuleSet;
  return module.default ?? module;
}

/** The rules that apply to a project (or, for the root of the repository, to all of them). */
export function loadRules(root: string): ResolvedRules {
  const key = path.resolve(root);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.time < CACHE_MS) {
    return cached.rules;
  }
  const base = findWorkspace(root)?.root ?? key;
  const layers = rulesFiles(root).map((file) => {
    const source = path.relative(base, file).split(path.sep).join('/');
    try {
      return { source, rules: loadFile(file) };
    } catch (error) {
      throw new CliError(`${source} could not be loaded: ${(error as Error).message}`);
    }
  });
  try {
    const rules = resolveRules(layers);
    cache.set(key, { time: Date.now(), rules });
    return rules;
  } catch (error) {
    throw error instanceof RulesError ? new CliError(error.message) : error;
  }
}

/** Forgets loaded rules, e.g. after a test wrote a new file. */
export const forgetRules = (): void => cache.clear();
