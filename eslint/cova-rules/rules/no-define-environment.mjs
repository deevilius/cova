import fs from 'node:fs';
import path from 'node:path';

import { keyName, normalizedFilename, staticString } from '../utils.mjs';

const CORE = '@comdirect-qa/cova-core';
const COMDIRECT = '@comdirect-qa/cova-comdirect';

const dependsOnComdirect = new Map();

/**
 * Gehört die Datei zu einem comdirect-Projekt? Entscheidet das nächste package.json oberhalb der Datei: es hängt
 * von @comdirect-qa/cova-comdirect ab. So gilt die Regel auch für neue Projekte, ohne Pfade zu pflegen.
 */
const isComdirectProject = (file) => {
  let dir = path.dirname(path.resolve(file));
  const visited = [];
  while (true) {
    if (dependsOnComdirect.has(dir)) return remember(visited, dependsOnComdirect.get(dir));
    visited.push(dir);
    const manifest = path.join(dir, 'package.json');
    if (fs.existsSync(manifest)) {
      let result = false;
      try {
        const {
          dependencies = {},
          devDependencies = {},
          peerDependencies = {},
        } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
        result = COMDIRECT in { ...dependencies, ...devDependencies, ...peerDependencies };
      } catch {
        // unlesbares package.json: kein comdirect-Projekt
      }
      return remember(visited, result);
    }
    const parent = path.dirname(dir);
    if (parent === dir) return remember(visited, false);
    dir = parent;
  }
};

const remember = (dirs, result) => {
  for (const dir of dirs) dependsOnComdirect.set(dir, result);
  return result;
};

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Verbietet defineEnvironment in comdirect-Projekten: Umgebungen entstehen dort nur mit comdirectEnvironment.',
    },
    schema: [],
    messages: {
      noDefineEnvironment:
        "Kein defineEnvironment in comdirect-Projekten. Nutze comdirectEnvironment({ stage, ... }) aus '" +
        COMDIRECT +
        "' – nur so gelten Stage-Defaults und die Produktions-Leitplanken (@prod-safe, kein @destructive, " +
        'Datenbanken read-only).',
    },
  },
  create(context) {
    if (!isComdirectProject(normalizedFilename(context))) return {};

    const namespaces = new Set();
    const report = (node) => context.report({ node, messageId: 'noDefineEnvironment' });

    return {
      ImportDeclaration(node) {
        if (staticString(node.source) !== CORE) return;
        for (const specifier of node.specifiers) {
          if (specifier.type === 'ImportSpecifier' && keyName(specifier.imported) === 'defineEnvironment')
            report(specifier);
          if (specifier.type === 'ImportNamespaceSpecifier') namespaces.add(specifier.local.name);
        }
      },
      MemberExpression(node) {
        if (
          node.object.type === 'Identifier' &&
          namespaces.has(node.object.name) &&
          keyName(node.property) === 'defineEnvironment'
        )
          report(node);
      },
    };
  },
};
