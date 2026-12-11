import { isSpecFile, keyName } from '../utils.mjs';

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Verbietet den direkten Zugriff auf die Playwright-page in Specs.',
    },
    schema: [],
    messages: {
      noPage:
        "Kein direkter Zugriff auf 'page' in Specs. Specs beschreiben nur, was der Actor tut: " +
        'lege Elemente als PageElement-Fabrik und Abläufe als Task unter src/screenplay/ an ' +
        'und rufe sie hier mit actor.attemptsTo(...) auf.',
    },
  },
  create(context) {
    if (!isSpecFile(context)) return {};

    return {
      // async ({ actor, page }) => … sowie const { page } = …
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
