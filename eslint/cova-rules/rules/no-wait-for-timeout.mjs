import { memberName } from '../utils.mjs';

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbids fixed waits with waitForTimeout and waits for an idle network.',
    },
    schema: [],
    messages: {
      noWait:
        'No waitForTimeout: fixed waits make tests slow and still flaky. ' +
        "Wait for a state instead, e.g. Wait.until(LoginPage.submit(), isVisible()) from '@serenity-js/core' " +
        "and '@serenity-js/web', or assert with Ensure.eventually(...).",
      noNetworkIdle:
        'No waiting for an idle network: Playwright discourages networkidle – pages with polling or analytics ' +
        'never become idle, and an idle network does not mean the page is ready. ' +
        'Wait for what the user sees instead, e.g. Wait.until(LoginPage.submit(), isVisible()).',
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
        if (node.callee.type === 'MemberExpression' && node.callee.object.type === 'Identifier')
          if (node.callee.object.name === 'WaitForNetworkIdle')
            context.report({ node: node.callee, messageId: 'noNetworkIdle' });
      },
      // waitForLoadState('networkidle'), goto(url, { waitUntil: 'networkidle' }) …
      Literal(node) {
        if (node.value === 'networkidle') context.report({ node, messageId: 'noNetworkIdle' });
      },
    };
  },
};
