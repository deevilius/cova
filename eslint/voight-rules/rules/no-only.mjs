import { memberName, rootIdentifier } from '../utils.mjs';

const TEST_FUNCTIONS = new Set(['it', 'describe', 'test']);

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Verbietet it.only/describe.only.',
    },
    schema: [],
    messages: {
      noOnly:
        "'{{call}}' darf nicht eingecheckt werden: es schaltet im Jenkins-Lauf alle anderen Tests ab. " +
        "Entferne '.only' und starte einzelne Tests lokal mit 'npx playwright test <datei> -g \"<titel>\"' " +
        "oder über 'voight run'.",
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
