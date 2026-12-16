import { memberName } from '../utils.mjs';

// `//div`, `(//li)[2]`, but not protocol-relative URLs such as `//cdn.example.com/x.js`.
const looksLikeXPath = (value) => {
  const text = value.trim();
  if (/^xpath=/i.test(text)) return true;
  if (!/^\(*\/\//.test(text)) return false;
  return !/^\/\/[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(text);
};

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbids XPath selectors.',
    },
    schema: [],
    messages: {
      noXPath:
        'No XPath selectors: they break with every layout change. ' +
        'Use stable selectors in a PageElement factory under src/screenplay/, preferably By.css(\'[data-testid="…"]\'), ' +
        'By.role(...) or By.cssContainingText(...).',
    },
  },
  create(context) {
    const checkString = (node, value) => {
      if (looksLikeXPath(value)) context.report({ node, messageId: 'noXPath' });
    };

    return {
      CallExpression(node) {
        const { callee } = node;
        if (callee.type === 'MemberExpression' && memberName(callee) === 'xpath')
          context.report({ node: callee.property, messageId: 'noXPath' });
      },
      Literal(node) {
        if (typeof node.value !== 'string') return;
        const parent = node.parent;
        // Module paths, property keys and directives are not selectors.
        if (parent && /^(Import|Export\w*)Declaration$|^ImportExpression$/.test(parent.type)) return;
        if (parent && parent.type === 'Property' && parent.key === node) return;
        if (parent && parent.type === 'TSLiteralType') return;
        checkString(node, node.value);
      },
      TemplateLiteral(node) {
        const first = node.quasis[0]?.value.cooked;
        if (first) checkString(node, first);
      },
    };
  },
};
