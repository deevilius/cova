import { memberName, rootIdentifier } from '../utils.mjs';

const TEST_FUNCTIONS = new Set(['it', 'describe', 'test']);

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbids it.only/describe.only.',
    },
    schema: [],
    messages: {
      noOnly:
        "'{{call}}' must not be committed: it switches off all other tests in the Jenkins run. " +
        "Remove '.only' and run single tests locally with 'npx playwright test <file> -g \"<title>\"' " +
        "or with 'cova run'.",
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (memberName(node) !== 'only') return;
        const root = rootIdentifier(node.object);
        if (!TEST_FUNCTIONS.has(root)) return;
        context.report({
          node: node.property,
          messageId: 'noOnly',
          data: { call: context.sourceCode.getText(node) },
        });
      },
    };
  },
};
