import { normalizedFilename, staticString } from '../utils.mjs';

const isPlaywrightTest = (source) => source === '@playwright/test' || source?.startsWith('@playwright/test/');
const isPlaywrightConfig = (file) => /(^|\/)playwright\.config\.[cm]?[jt]s$/.test(file);

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Verbietet Importe aus @playwright/test in Projekten (außer playwright.config.ts).',
    },
    schema: [],
    messages: {
      noImport:
        "Kein Import aus '@playwright/test' in Voight-Projekten. Importiere describe/it aus '@comdirect-qa/voight-core' " +
        "und prüfe mit Ensure.that(...) aus '@serenity-js/assertions' statt mit expect(...). " +
        'Direkter Seitenzugriff gehört in PageElement-Fabriken und Tasks unter src/screenplay/.',
    },
  },
  create(context) {
    if (isPlaywrightConfig(normalizedFilename(context))) return {};

    const check = (node, sourceNode) => {
      if (isPlaywrightTest(staticString(sourceNode))) context.report({ node, messageId: 'noImport' });
    };

    return {
      ImportDeclaration: (node) => check(node, node.source),
      ExportNamedDeclaration: (node) => node.source && check(node, node.source),
      ExportAllDeclaration: (node) => check(node, node.source),
      ImportExpression: (node) => check(node, node.source),
      TSImportEqualsDeclaration: (node) =>
        node.moduleReference.type === 'TSExternalModuleReference' &&
        check(node, node.moduleReference.expression),
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'require')
          check(node, node.arguments[0]);
      },
    };
  },
};
