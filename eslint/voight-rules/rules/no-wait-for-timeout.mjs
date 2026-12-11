import { memberName } from '../utils.mjs';

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Verbietet feste Wartezeiten mit waitForTimeout.',
    },
    schema: [],
    messages: {
      noWait:
        'Kein waitForTimeout: feste Wartezeiten machen Tests langsam und trotzdem instabil. ' +
        "Warte auf einen Zustand, z. B. Wait.until(LoginPage.submit(), isVisible()) aus '@serenity-js/core' " +
        "und '@serenity-js/web', oder prüfe mit Ensure.eventually(...).",
    },
  },
  create(context) {
    return {
      MemberExpression(node) {
        if (memberName(node) === 'waitForTimeout')
          context.report({ node: node.property, messageId: 'noWait' });
      },
      CallExpression(node) {
        if (node.callee.type === 'Identifier' && node.callee.name === 'waitForTimeout')
          context.report({ node: node.callee, messageId: 'noWait' });
      },
    };
  },
};
