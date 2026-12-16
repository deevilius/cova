import fs from 'node:fs';
import path from 'node:path';

import { keyName, normalizedFilename, staticString } from '../utils.mjs';

const CORE = '@comdirect-qa/cova-core';
const COMDIRECT = '@comdirect-qa/cova-comdirect';

const dependsOnComdirect = new Map();

/**
 * Does the file belong to a comdirect project? The nearest package.json above the file decides: it depends on
 * @comdirect-qa/cova-comdirect. This way the rule also covers new projects without maintaining paths.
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
        // unreadable package.json: not a comdirect project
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
        'Forbids defineEnvironment in comdirect projects: environments there are only created with comdirectEnvironment.',
    },
    schema: [],
    messages: {
      noDefineEnvironment:
        "No defineEnvironment in comdirect projects. Use comdirectEnvironment({ stage, ... }) from '" +
        COMDIRECT +
        "' – only then do the stage defaults and the production guardrails apply (@prod-safe, no @destructive, " +
        'read-only databases).',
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
