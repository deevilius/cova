import { isSpecFile, keyName } from '../utils.mjs';

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbids direct access to the Playwright page in specs.',
    },
    schema: [],
    messages: {
      noPage:
        "No direct access to 'page' in specs. Specs only describe what the actor does: " +
        'create elements as PageElement factories and flows as Tasks under src/screenplay/ ' +
        'and call them here with actor.attemptsTo(...).',
    },
  },
  create(context) {
    if (!isSpecFile(context)) return {};

    return {
      // async ({ actor, page }) => … and const { page } = …
      'ObjectPattern > Property'(node) {
        if (keyName(node.key) === 'page' && !node.computed) context.report({ node, messageId: 'noPage' });
      },
      // page.goto(...), page.locator(...), page['click'](...)
      MemberExpression(node) {
        if (node.object.type === 'Identifier' && node.object.name === 'page')
          context.report({ node: node.object, messageId: 'noPage' });
      },
    };
  },
};
