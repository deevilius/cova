import { isSpecFile, keyName, memberName, staticString } from '../utils.mjs';

export const KNOWN_TAGS = ['@smoke', '@regression', '@destructive', '@a11y', '@prod-safe'];
const TEST_MODIFIERS = new Set(['fixme', 'skip', 'fail', 'slow', 'only']);

/** Liefert für `it(...)`, `it.fixme(...)` usw. den Aufruf-Namen, sonst `undefined`. */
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
      description: 'Verlangt an jedem Test ein Options-Objekt mit mindestens einem bekannten Tag.',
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
        "{{call}}('{{title}}', …) hat keine Tags. Ergänze ein Options-Objekt als zweites Argument, " +
        "z. B. {{call}}('{{title}}', { tag: ['@regression'] }, async ({ actor }) => …) " +
        '– in comdirect-Projekten { tag: [Tags.regression] }. Bekannte Tags: {{known}}.',
      missingTag:
        "Das Options-Objekt von {{call}}('{{title}}', …) hat kein 'tag'. " +
        "Ergänze z. B. tag: ['@regression'] bzw. tag: [Tags.regression]. Bekannte Tags: {{known}}.",
      noKnownTag:
        "{{call}}('{{title}}', …) hat keinen bekannten Tag. Verwende mindestens einen von {{known}} " +
        "oder Tags.* aus '@comdirect-qa/voight-comdirect' – nur damit landet der Test in den richtigen Läufen " +
        '(z. B. @prod-safe für Produktion, @destructive nie in Produktion).',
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
        element.object.name === 'Tags'
      );
    };

    return {
      CallExpression(node) {
        const call = testCallName(node.callee);
        if (!call) return;
        // it.fixme() / it.skip(condition, reason) innerhalb eines Tests haben keinen Titel – ignorieren.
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
