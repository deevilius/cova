import { keyName, staticString } from '../utils.mjs';

// Vergleich ohne Groß-/Kleinschreibung, `_` und `-`: password, PASSWORD, api_key, client-secret, …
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

/** Steht der Knoten (irgendwo) innerhalb eines secret(...)- oder plaintext(...)-Aufrufs? */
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
      description: 'Verbietet Klartext-Zugangsdaten außerhalb von secret(...)/plaintext(...).',
    },
    schema: [],
    messages: {
      hardcoded:
        "Klartext-Zugangsdaten für '{{name}}'. Lies Geheimnisse mit secret('{{envName}}') aus der Umgebung " +
        '(lokal aus .env.local, in Jenkins aus den Credentials). Nur für öffentlich bekannte Demo-Werte: ' +
        "plaintext('…', { reason: 'warum das unkritisch ist' }).",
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
      // { password: 'geheim' }
      Property(node) {
        if (node.parent.type !== 'ObjectExpression') return;
        check(keyName(node.key), node.value);
      },
      // class X { password = 'geheim' }
      PropertyDefinition(node) {
        check(keyName(node.key), node.value);
      },
      // const password = 'geheim'
      VariableDeclarator(node) {
        if (node.id.type === 'Identifier') check(node.id.name, node.init);
      },
      // options.password = 'geheim'
      AssignmentExpression(node) {
        if (node.left.type === 'MemberExpression') check(keyName(node.left.property), node.right);
        else if (node.left.type === 'Identifier') check(node.left.name, node.right);
      },
    };
  },
};
