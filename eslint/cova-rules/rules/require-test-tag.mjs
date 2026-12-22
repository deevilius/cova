import { isSpecFile, keyName, memberName, staticString } from '../utils.mjs';

export const KNOWN_TAGS = ['@smoke', '@regression', '@destructive', '@a11y', '@prod-safe'];
/** `Tags.next` and `Tags.outgoing` go away after a release, so they need another tag beside them. */
const RELEASE_TAGS = new Set(['next', 'outgoing']);
const TEST_MODIFIERS = new Set(['fixme', 'skip', 'fail', 'slow', 'only']);

/** Returns the call name for `it(...)`, `it.fixme(...)` etc., otherwise `undefined`. */
const testCallName = (callee) => {
  if (callee.type === 'Identifier' && callee.name === 'it') return 'it';
  if (
    callee.type === 'MemberExpression' &&
    callee.object.type === 'Identifier' &&
    callee.object.name === 'it' &&
    TEST_MODIFIERS.has(memberName(callee))
  )
    return `it.${memberName(callee)}`;
  return undefined;
};

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Requires an options object with at least one known tag on every test.',
    },
    schema: [
      {
        type: 'object',
        properties: { knownTags: { type: 'array', items: { type: 'string' } } },
        additionalProperties: false,
      },
    ],
    messages: {
      missingOptions:
        "{{call}}('{{title}}', …) has no tags. Add an options object as the second argument, " +
        "e.g. {{call}}('{{title}}', { tag: ['@regression'] }, async ({ actor }) => …) " +
        '– in comdirect projects { tag: [Tags.regression] }. Known tags: {{known}}.',
      missingTag:
        "The options object of {{call}}('{{title}}', …) has no 'tag'. " +
        "Add e.g. tag: ['@regression'] or tag: [Tags.regression]. Known tags: {{known}}.",
      noKnownTag:
        "{{call}}('{{title}}', …) has no known tag. Use at least one of {{known}} " +
        "or Tags.* from '@comdirect-qa/cova-comdirect' – only then does the test end up in the right runs " +
        '(e.g. @prod-safe for production, @destructive never in production). @next and @outgoing are only additions.',
    },
  },
  create(context) {
    if (!isSpecFile(context)) return {};
    const known = context.options[0]?.knownTags ?? KNOWN_TAGS;
    const knownList = known.join(' ');

    const isKnownTag = (element) => {
      if (!element) return false;
      const text = staticString(element);
      if (text !== undefined) return known.includes(text);
      // Tags.smoke, Tags['prodSafe']
      return (
        element.type === 'MemberExpression' &&
        element.object.type === 'Identifier' &&
        element.object.name === 'Tags' &&
        !RELEASE_TAGS.has(memberName(element))
      );
    };

    return {
      CallExpression(node) {
        const call = testCallName(node.callee);
        if (!call) return;
        // it.fixme() / it.skip(condition, reason) inside a test have no title – ignore them.
        const [titleNode, options] = node.arguments;
        const title = staticString(titleNode) ?? (titleNode?.type === 'TemplateLiteral' ? '…' : undefined);
        if (title === undefined) return;

        const data = { call, title: title.length > 40 ? `${title.slice(0, 40)}…` : title, known: knownList };

        if (!options || options.type !== 'ObjectExpression') {
          context.report({ node: titleNode, messageId: 'missingOptions', data });
          return;
        }
        const tagProperty = options.properties.find((p) => p.type === 'Property' && keyName(p.key) === 'tag');
        if (!tagProperty) {
          context.report({ node: options, messageId: 'missingTag', data });
          return;
        }
        const value = tagProperty.value;
        const elements = value.type === 'ArrayExpression' ? value.elements : [value];
        if (!elements.some(isKnownTag)) context.report({ node: value, messageId: 'noKnownTag', data });
      },
    };
  },
};
