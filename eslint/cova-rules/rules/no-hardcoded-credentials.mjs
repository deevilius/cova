import { keyName, staticString } from '../utils.mjs';

// Compared ignoring case, `_` and `-`: password, PASSWORD, api_key, client-secret, … ('passwort' is the German
// field name used by German applications.)
const SENSITIVE = new Set([
  'password',
  'passwort',
  'passwd',
  'pwd',
  'pin',
  'token',
  'accesstoken',
  'refreshtoken',
  'authtoken',
  'bearertoken',
  'apikey',
  'secret',
  'clientsecret',
  'privatekey',
]);
const isSensitive = (name) =>
  typeof name === 'string' && SENSITIVE.has(name.replace(/[_-]/g, '').toLowerCase());

const WRAPPERS = new Set(['secret', 'plaintext']);

/** Is the node (anywhere) inside a secret(...) or plaintext(...) call? */
const insideWrapper = (node) => {
  for (let current = node.parent; current; current = current.parent) {
    if (
      current.type === 'CallExpression' &&
      current.callee.type === 'Identifier' &&
      WRAPPERS.has(current.callee.name)
    )
      return true;
  }
  return false;
};

/** @type {import('eslint').Rule.RuleModule} */
export default {
  meta: {
    type: 'problem',
    docs: {
      description: 'Forbids plain-text credentials outside secret(...)/plaintext(...).',
    },
    schema: [],
    messages: {
      hardcoded:
        "Plain-text credentials for '{{name}}'. Read secrets with secret('{{envName}}') from the environment " +
        '(locally from .env.<environment>, in Jenkins from the credentials). Only for publicly known demo values: ' +
        "plaintext('…', { reason: 'why this is harmless' }).",
    },
  },
  create(context) {
    const check = (name, valueNode) => {
      if (!isSensitive(name) || !valueNode) return;
      const value = staticString(valueNode);
      if (!value || insideWrapper(valueNode)) return;
      const envName = name
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/-/g, '_')
        .toUpperCase();
      context.report({ node: valueNode, messageId: 'hardcoded', data: { name, envName } });
    };

    return {
      // { password: 'secret' }
      Property(node) {
        if (node.parent.type !== 'ObjectExpression') return;
        check(keyName(node.key), node.value);
      },
      // class X { password = 'secret' }
      PropertyDefinition(node) {
        check(keyName(node.key), node.value);
      },
      // const password = 'secret'
      VariableDeclarator(node) {
        if (node.id.type === 'Identifier') check(node.id.name, node.init);
      },
      // options.password = 'secret'
      AssignmentExpression(node) {
        if (node.left.type === 'MemberExpression') check(keyName(node.left.property), node.right);
        else if (node.left.type === 'Identifier') check(node.left.name, node.right);
      },
    };
  },
};
