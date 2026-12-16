import { memberName } from '../utils.mjs';

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbids fixed waits with waitForTimeout.',
    },
    schema: [],
    messages: {
      noWait:
        'No waitForTimeout: fixed waits make tests slow and still flaky. ' +
        "Wait for a state instead, e.g. Wait.until(LoginPage.submit(), isVisible()) from '@serenity-js/core' " +
        "and '@serenity-js/web', or assert with Ensure.eventually(...).",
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
