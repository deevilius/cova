import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, URL } from 'node:url';

import { createJiti } from 'jiti';

const FILE = 'cova.rules.ts';
/** The TypeScript source: lint runs before the first build. */
const RULES_SOURCE = fileURLToPath(new URL('../../packages/core/src/rules/index.ts', import.meta.url));
const SEVERITY = { off: 'off', warning: 'warn', error: 'error' };

/**
 * The ESLint configuration of the `cova/*` rules as `cova.rules.ts` sets them (docs/guide/rules.md): one block for
 * all projects from the shared file, one more for every project with a file of its own.
 */
export function projectRules(root, plugin) {
  const jiti = createJiti(import.meta.url, {
    moduleCache: false,
    alias: { '@comdirect-qa/cova-core/rules': RULES_SOURCE },
  });
  const { resolveRules } = jiti(RULES_SOURCE);
  const layer = (file) => {
    const absolute = path.join(root, file);
    if (!fs.existsSync(absolute)) return [];
    const module = jiti(absolute);
    return [{ source: file, rules: module.default ?? module }];
  };
  const block = (files, layers) => {
    const { rules, tags } = resolveRules(layers);
    return {
      files,
      plugins: { cova: plugin },
      rules: Object.fromEntries(
        Object.keys(plugin.rules).map((name) => {
          const severity = SEVERITY[rules.get(`cova/${name}`).level];
          return [`cova/${name}`, name === 'require-test-tag' ? [severity, { knownTags: tags }] : severity];
        }),
      ),
    };
  };
  const code = '**/*.{ts,mts,cts,js,mjs,cjs}';
  const shared = layer(FILE);
  const folder = path.join(root, 'projects');
  const projects = fs.existsSync(folder) ? fs.readdirSync(folder).sort() : [];
  return [
    block([`projects/${code}`], shared),
    ...projects.flatMap((name) => {
      const own = layer(`projects/${name}/${FILE}`);
      return own.length > 0 ? [block([`projects/${name}/${code}`], [...shared, ...own])] : [];
    }),
  ];
}
