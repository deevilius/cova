import { normalizedFilename, staticString } from '../utils.mjs';

const isPlaywrightTest = (source) => source === '@playwright/test' || source?.startsWith('@playwright/test/');
const isPlaywrightConfig = (file) => /(^|\/)playwright\.config\.[cm]?[jt]s$/.test(file);

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbids imports from @playwright/test in projects (except playwright.config.ts).',
    },
    schema: [],
    messages: {
      noImport:
        "No import from '@playwright/test' in COVA projects. Import describe/it from '@comdirect-qa/cova-core' " +
        "and assert with Ensure.that(...) from '@serenity-js/assertions' instead of expect(...). " +
        'Direct page access belongs in PageElement factories and Tasks under src/screenplay/.',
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
